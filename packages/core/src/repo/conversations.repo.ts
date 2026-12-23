import type { Db } from '../db/database';
import type { ConversationRow, MessageRow } from './rows';

export class ConversationsRepo {
  constructor(private readonly db: Db) {}

  create(row: ConversationRow): void {
    this.db
      .prepare('INSERT INTO conversations (id, title, tabs_hash, focus, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(row.id, row.title, row.tabs_hash, row.focus, row.created_at, row.updated_at);
  }

  rename(id: string, title: string): boolean {
    return this.db.prepare('UPDATE conversations SET title = ? WHERE id = ?').run(title, id).changes > 0;
  }

  get(id: string): ConversationRow | undefined {
    return this.db.prepare('SELECT * FROM conversations WHERE id = ?').get(id) as ConversationRow | undefined;
  }

  list(limit = 100): (ConversationRow & { message_count: number })[] {
    return this.db
      .prepare(
        `SELECT c.*, (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id) AS message_count
         FROM conversations c ORDER BY c.updated_at DESC LIMIT ?`,
      )
      .all(limit) as (ConversationRow & { message_count: number })[];
  }

  touch(id: string, updatedAt: number, tabsHash?: string | null): void {
    if (tabsHash === undefined) {
      this.db.prepare('UPDATE conversations SET updated_at = ? WHERE id = ?').run(updatedAt, id);
    } else {
      this.db.prepare('UPDATE conversations SET updated_at = ?, tabs_hash = ? WHERE id = ?').run(updatedAt, tabsHash, id);
    }
  }

  delete(id: string): boolean {
    return this.db.prepare('DELETE FROM conversations WHERE id = ?').run(id).changes > 0;
  }

  addMessage(row: Omit<MessageRow, 'seq'>): number {
    const seq =
      ((this.db.prepare('SELECT MAX(seq) FROM messages WHERE conversation_id = ?').pluck().get(row.conversation_id) as
        | number
        | null) ?? 0) + 1;
    this.db
      .prepare(
        `INSERT INTO messages (id, conversation_id, seq, role, ui, llm, provider_key, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(row.id, row.conversation_id, seq, row.role, row.ui, row.llm, row.provider_key, row.created_at);
    return seq;
  }

  updateMessage(id: string, patch: { ui?: string; llm?: string | null; provider_key?: string | null }): void {
    const sets: string[] = [];
    const params: unknown[] = [];
    for (const [key, value] of Object.entries(patch)) {
      if (value === undefined) continue;
      sets.push(`${key} = ?`);
      params.push(value);
    }
    if (!sets.length) return;
    this.db.prepare(`UPDATE messages SET ${sets.join(', ')} WHERE id = ?`).run(...params, id);
  }

  deleteMessages(ids: string[]): void {
    this.db.prepare('DELETE FROM messages WHERE id IN (SELECT value FROM json_each(?))').run(JSON.stringify(ids));
  }

  messages(conversationId: string): MessageRow[] {
    return this.db
      .prepare('SELECT * FROM messages WHERE conversation_id = ? ORDER BY seq')
      .all(conversationId) as MessageRow[];
  }

  message(id: string): MessageRow | undefined {
    return this.db.prepare('SELECT * FROM messages WHERE id = ?').get(id) as MessageRow | undefined;
  }

  all(): ConversationRow[] {
    return this.db.prepare('SELECT * FROM conversations ORDER BY created_at').all() as ConversationRow[];
  }
}
