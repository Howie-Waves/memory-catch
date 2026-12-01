import type { Db } from './database';

interface Migration {
  version: number;
  sql: string;
}

const FTS_TOKENIZER = `tokenize = 'porter unicode61 remove_diacritics 2'`;

/**
 * Append-only list of schema migrations. Never edit a migration that has shipped;
 * add a new one instead.
 */
export const MIGRATIONS: Migration[] = [
  {
    version: 1,
    sql: `
      CREATE TABLE sessions (
        id INTEGER PRIMARY KEY,
        name TEXT,
        name_source TEXT NOT NULL DEFAULT 'none',
        source TEXT NOT NULL,
        client_session_key TEXT UNIQUE,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX sessions_created ON sessions(created_at DESC, id DESC);

      CREATE TABLE items (
        id INTEGER PRIMARY KEY,
        url TEXT NOT NULL,
        url_key TEXT NOT NULL UNIQUE,
        title TEXT NOT NULL,
        domain TEXT NOT NULL,
        favicon_url TEXT,
        kind TEXT,
        summary TEXT,
        key_points TEXT NOT NULL DEFAULT '[]',
        keywords TEXT NOT NULL DEFAULT '[]',
        lang TEXT,
        meta TEXT NOT NULL DEFAULT '{}',
        text TEXT,
        text_hash TEXT,
        text_truncated INTEGER NOT NULL DEFAULT 0,
        word_count INTEGER NOT NULL DEFAULT 0,
        content_source TEXT NOT NULL DEFAULT 'none',
        note TEXT,
        status TEXT NOT NULL DEFAULT 'active',
        extract_state TEXT NOT NULL DEFAULT 'done',
        enrich_state TEXT NOT NULL DEFAULT 'pending',
        embed_state TEXT NOT NULL DEFAULT 'pending',
        enriched_hash TEXT,
        last_error TEXT,
        first_captured_at INTEGER NOT NULL,
        last_captured_at INTEGER NOT NULL,
        capture_count INTEGER NOT NULL DEFAULT 0,
        last_session_id INTEGER REFERENCES sessions(id) ON DELETE SET NULL,
        open_count INTEGER NOT NULL DEFAULT 0,
        last_opened_at INTEGER,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX items_recent ON items(status, last_captured_at DESC, id DESC);
      CREATE INDEX items_domain ON items(domain);
      CREATE INDEX items_kind ON items(kind);

      CREATE TABLE item_tags (
        item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
        tag TEXT NOT NULL COLLATE NOCASE,
        source TEXT NOT NULL DEFAULT 'ai',
        PRIMARY KEY (item_id, tag)
      );
      CREATE INDEX item_tags_tag ON item_tags(tag);

      CREATE TABLE captures (
        id INTEGER PRIMARY KEY,
        item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
        session_id INTEGER NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
        captured_at INTEGER NOT NULL,
        tab_meta TEXT NOT NULL DEFAULT '{}',
        closed INTEGER NOT NULL DEFAULT 0,
        UNIQUE (item_id, session_id)
      );
      CREATE INDEX captures_session ON captures(session_id);
      CREATE INDEX captures_time ON captures(captured_at);

      CREATE TABLE chunks (
        id INTEGER PRIMARY KEY,
        item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
        idx INTEGER NOT NULL,
        text TEXT NOT NULL,
        embedding BLOB,
        embed_model TEXT,
        UNIQUE (item_id, idx)
      );

      CREATE VIRTUAL TABLE items_fts USING fts5(title, summary, keywords, tags, note, url, ${FTS_TOKENIZER});
      CREATE VIRTUAL TABLE chunks_fts USING fts5(text, ${FTS_TOKENIZER});

      CREATE TRIGGER items_fts_delete AFTER DELETE ON items BEGIN
        DELETE FROM items_fts WHERE rowid = old.id;
      END;
      CREATE TRIGGER chunks_fts_delete AFTER DELETE ON chunks BEGIN
        DELETE FROM chunks_fts WHERE rowid = old.id;
      END;

      CREATE TABLE jobs (
        id INTEGER PRIMARY KEY,
        type TEXT NOT NULL,
        priority INTEGER NOT NULL DEFAULT 50,
        item_id INTEGER REFERENCES items(id) ON DELETE CASCADE,
        session_id INTEGER REFERENCES sessions(id) ON DELETE CASCADE,
        payload TEXT NOT NULL DEFAULT '{}',
        state TEXT NOT NULL DEFAULT 'queued',
        attempts INTEGER NOT NULL DEFAULT 0,
        max_attempts INTEGER NOT NULL DEFAULT 3,
        run_after INTEGER NOT NULL,
        last_error TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX jobs_ready ON jobs(state, priority, run_after);
      CREATE UNIQUE INDEX jobs_item_active ON jobs(type, item_id)
        WHERE state IN ('queued', 'running') AND item_id IS NOT NULL;
      CREATE UNIQUE INDEX jobs_session_active ON jobs(type, session_id)
        WHERE state IN ('queued', 'running') AND session_id IS NOT NULL AND item_id IS NULL;

      CREATE TABLE conversations (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        tabs_hash TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX conversations_updated ON conversations(updated_at DESC);

      CREATE TABLE messages (
        id TEXT PRIMARY KEY,
        conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
        seq INTEGER NOT NULL,
        role TEXT NOT NULL,
        ui TEXT NOT NULL,
        llm TEXT,
        provider_key TEXT,
        created_at INTEGER NOT NULL,
        UNIQUE (conversation_id, seq)
      );

      CREATE TABLE settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
    `,
  },
  {
    version: 2,
    sql: `
      -- model usage per local day, slot and model (kept when the library is wiped: it is about money spent)
      CREATE TABLE llm_usage (
        day TEXT NOT NULL,
        slot TEXT NOT NULL,
        model TEXT NOT NULL,
        calls INTEGER NOT NULL DEFAULT 0,
        input_tokens INTEGER NOT NULL DEFAULT 0,
        output_tokens INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (day, slot, model)
      );
    `,
  },
  {
    version: 3,
    sql: `
      -- 'auto': remembered while the user read the page; 'manual': caught on purpose
      ALTER TABLE items ADD COLUMN origin TEXT NOT NULL DEFAULT 'manual';

      -- a mirror of the browser history (titles and links only), for finding pages that were never saved
      CREATE TABLE history (
        id INTEGER PRIMARY KEY,
        url_key TEXT NOT NULL UNIQUE,
        url TEXT NOT NULL,
        title TEXT NOT NULL,
        domain TEXT NOT NULL,
        last_visit_at INTEGER NOT NULL,
        visit_count INTEGER NOT NULL DEFAULT 1
      );
      CREATE INDEX history_last_visit ON history (last_visit_at);
      CREATE VIRTUAL TABLE history_fts USING fts5(title, url, ${FTS_TOKENIZER});
      CREATE TRIGGER history_fts_delete AFTER DELETE ON history BEGIN
        DELETE FROM history_fts WHERE rowid = old.id;
      END;
    `,
  },
];

export function migrate(db: Db): number[] {
  db.exec('CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at INTEGER NOT NULL)');
  const applied = new Set(db.prepare('SELECT version FROM schema_migrations').pluck().all() as number[]);
  const ran: number[] = [];
  for (const migration of MIGRATIONS) {
    if (applied.has(migration.version)) continue;
    db.transaction(() => {
      db.exec(migration.sql);
      db.prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)').run(migration.version, Date.now());
    })();
    ran.push(migration.version);
  }
  return ran;
}
