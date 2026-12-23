import { beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type Db } from '../db/database';
import { LATEST_VERSION, migrate } from '../db/migrations';
import { createRepos, type Repos } from './index';
import { itemRow } from '../test/fixtures';

let db: Db;
let repos: Repos;
const now = Date.UTC(2026, 10, 30);

beforeEach(() => {
  db = openDatabase(':memory:');
  repos = createRepos(db);
});

const count = (sql: string, ...params: unknown[]) => db.prepare(sql).pluck().get(...params) as number;

describe('migrations', () => {
  it('is idempotent', () => {
    expect(migrate(db)).toEqual([]);
    expect(count('SELECT COUNT(*) FROM schema_migrations')).toBe(LATEST_VERSION);
  });
});

describe('items + full-text index', () => {
  it('indexes segmented Chinese text so single words match', () => {
    const id = repos.items.insert(itemRow({ title: 'Rust 异步编程入门', summary: '介绍 Tokio 运行时与稀疏注意力' }));
    repos.items.setAiTags(id, ['Rust', '异步']);
    repos.items.syncFts(id);
    const hit = (q: string) => db.prepare('SELECT rowid FROM items_fts WHERE items_fts MATCH ?').pluck().all(q);
    expect(hit('"异步"')).toEqual([id]);
    expect(hit('"注意力"')).toEqual([id]);
    expect(hit('"tokio"')).toEqual([id]);
    expect(hit('"rust"')).toEqual([id]);
  });

  it('keeps user tags when AI tags are replaced', () => {
    const id = repos.items.insert(itemRow());
    repos.items.setUserTags(id, ['thesis', '#Chapter3']);
    repos.items.setAiTags(id, ['rag', 'THESIS']);
    expect(repos.items.tags(id)).toEqual([
      { tag: 'thesis', source: 'user' },
      { tag: 'Chapter3', source: 'user' },
      { tag: 'rag', source: 'ai' },
    ]);
    repos.items.setAiTags(id, ['retrieval']);
    expect(repos.items.tags(id).map((t) => t.tag)).toEqual(['thesis', 'Chapter3', 'retrieval']);
  });

  it('cascades deletes to captures, chunks, tags and both FTS tables', () => {
    const sessionId = repos.sessions.insert({ name: null, name_source: 'none', source: 'tab', client_session_key: 'k1', created_at: now });
    const id = repos.items.insert(itemRow());
    repos.items.setAiTags(id, ['a']);
    repos.items.syncFts(id);
    repos.captures.insertIfAbsent(id, sessionId, now, {});
    repos.chunks.replaceForItem(id, ['first chunk', 'second chunk']);
    repos.jobs.enqueue({ type: 'enrich', itemId: id }, now);

    expect(repos.items.delete(id)).toBe(true);
    for (const table of ['captures', 'chunks', 'item_tags', 'items_fts', 'chunks_fts', 'jobs']) {
      expect(count(`SELECT COUNT(*) FROM ${table}`), table).toBe(0);
    }
  });

  it('paginates by last capture time with a cursor', () => {
    const ids = [1, 2, 3, 4, 5].map((n) => repos.items.insert(itemRow({ last_captured_at: now + n * 1000 })));
    const first = repos.items.list({}, undefined, 2);
    expect(first.map((r) => r.id)).toEqual([ids[4], ids[3]]);
    const last = first.at(-1)!;
    const second = repos.items.list({}, { lastCapturedAt: last.last_captured_at, id: last.id }, 2);
    expect(second.map((r) => r.id)).toEqual([ids[2], ids[1]]);
  });
});

describe('captures', () => {
  it('records each item at most once per session', () => {
    const sessionId = repos.sessions.insert({ name: null, name_source: 'none', source: 'tab', client_session_key: 'k2', created_at: now });
    const id = repos.items.insert(itemRow());
    expect(repos.captures.insertIfAbsent(id, sessionId, now, { closed: true })).toBe(true);
    expect(repos.captures.insertIfAbsent(id, sessionId, now + 1, {})).toBe(false);
    expect(repos.captures.countClosed()).toBe(1);
  });
});

describe('chunks', () => {
  it('round-trips float32 embeddings through blobs', () => {
    const id = repos.items.insert(itemRow());
    const [chunk] = repos.chunks.replaceForItem(id, ['hello']);
    const vector = new Float32Array([0.25, -0.5, 1]);
    repos.chunks.setEmbedding(chunk!.id, vector, 'm1');
    const stored = [...repos.chunks.embeddings('m1')];
    expect(stored).toHaveLength(1);
    expect(Array.from(stored[0]!.vector)).toEqual([0.25, -0.5, 1]);
    expect([...repos.chunks.embeddings('other-model')]).toHaveLength(0);
  });
});

describe('jobs', () => {
  it('refuses a duplicate active job for the same item and type', () => {
    const id = repos.items.insert(itemRow());
    const first = repos.jobs.enqueue({ type: 'enrich', itemId: id }, now);
    expect(first).not.toBeNull();
    expect(repos.jobs.enqueue({ type: 'enrich', itemId: id }, now)).toBeNull();
    expect(repos.jobs.enqueue({ type: 'embed', itemId: id }, now)).not.toBeNull();
    repos.jobs.complete(first!, now);
    expect(repos.jobs.enqueue({ type: 'enrich', itemId: id }, now)).not.toBeNull();
  });

  it('claims by priority and respects run_after', () => {
    const a = repos.items.insert(itemRow());
    const b = repos.items.insert(itemRow());
    repos.jobs.enqueue({ type: 'embed', itemId: a, priority: 30 }, now);
    repos.jobs.enqueue({ type: 'extract', itemId: b, priority: 10, runAfter: now + 60_000 }, now);
    repos.jobs.enqueue({ type: 'enrich', itemId: b, priority: 20 }, now);
    expect(repos.jobs.claimNext(['embed', 'extract', 'enrich'], now)?.type).toBe('enrich');
    expect(repos.jobs.claimNext(['embed', 'extract', 'enrich'], now)?.type).toBe('embed');
    expect(repos.jobs.claimNext(['embed', 'extract', 'enrich'], now)).toBeUndefined();
    expect(repos.jobs.claimNext(['extract'], now + 60_000)?.type).toBe('extract');
  });

  it('puts running jobs back in the queue after a crash', () => {
    const a = repos.items.insert(itemRow());
    repos.jobs.enqueue({ type: 'embed', itemId: a }, now);
    repos.jobs.claimNext(['embed'], now);
    expect(repos.jobs.status()).toEqual({ queued: 0, running: 1, failed: 0 });
    expect(repos.jobs.resetRunning(now)).toBe(1);
    expect(repos.jobs.status()).toEqual({ queued: 1, running: 0, failed: 0 });
  });
});

describe('settings', () => {
  it('stores JSON values', () => {
    repos.settings.set('x', { a: 1 });
    expect(repos.settings.get('x')).toEqual({ a: 1 });
    repos.settings.set('x', { a: 2 });
    expect(repos.settings.get('x')).toEqual({ a: 2 });
    repos.settings.delete('x');
    expect(repos.settings.get('x')).toBeUndefined();
  });
});
