import type { Db } from '../db/database';
import { parseJson } from './rows';

export interface TopicRow {
  id: number;
  name: string;
  /** 'auto' = from tags and titles, 'model' = named by the model, 'user' = the user's own name (never changed). */
  name_source: 'auto' | 'model' | 'user';
  keywords: string[];
  /** The pages it had when it was named. */
  named_for: number[];
  created_at: number;
  updated_at: number;
}

export interface TopicMember {
  item_id: number;
  topic_id: number;
  score: number;
}

type StoredTopic = Omit<TopicRow, 'keywords' | 'named_for'> & { keywords: string; named_for: string };

const read = (row: StoredTopic): TopicRow => ({ ...row, keywords: parseJson(row.keywords, []), named_for: parseJson(row.named_for, []) });

/** Groups of pages about the same subject, and which page is in which group (at most one). */
export class TopicsRepo {
  constructor(private readonly db: Db) {}

  all(): TopicRow[] {
    return (this.db.prepare('SELECT * FROM topics ORDER BY id').all() as StoredTopic[]).map(read);
  }

  get(id: number): TopicRow | undefined {
    const row = this.db.prepare('SELECT * FROM topics WHERE id = ?').get(id) as StoredTopic | undefined;
    return row && read(row);
  }

  insert(topic: Omit<TopicRow, 'id'>): number {
    return Number(
      this.db
        .prepare('INSERT INTO topics (name, name_source, keywords, named_for, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
        .run(topic.name, topic.name_source, JSON.stringify(topic.keywords), JSON.stringify(topic.named_for), topic.created_at, topic.updated_at).lastInsertRowid,
    );
  }

  update(id: number, topic: Pick<TopicRow, 'name' | 'name_source' | 'keywords' | 'named_for' | 'updated_at'>): void {
    this.db
      .prepare('UPDATE topics SET name = ?, name_source = ?, keywords = ?, named_for = ?, updated_at = ? WHERE id = ?')
      .run(topic.name, topic.name_source, JSON.stringify(topic.keywords), JSON.stringify(topic.named_for), topic.updated_at, id);
  }

  delete(id: number): void {
    this.db.prepare('DELETE FROM topics WHERE id = ?').run(id);
  }

  count(): number {
    return this.db.prepare('SELECT COUNT(*) FROM topics').pluck().get() as number;
  }

  /** Pages of all topics, the most typical first. */
  members(): TopicMember[] {
    return this.db.prepare('SELECT item_id, topic_id, score FROM item_topics ORDER BY score DESC, item_id').all() as TopicMember[];
  }

  /** Active pages of all topics with their dates, the most typical first. */
  activeMembers(): (TopicMember & { first_captured_at: number; last_captured_at: number })[] {
    return this.db
      .prepare(
        `SELECT it.item_id, it.topic_id, it.score, i.first_captured_at, i.last_captured_at
         FROM item_topics it JOIN items i ON i.id = it.item_id WHERE i.status = 'active' ORDER BY it.score DESC, it.item_id`,
      )
      .all() as (TopicMember & { first_captured_at: number; last_captured_at: number })[];
  }

  replaceMembers(members: TopicMember[]): void {
    this.db.prepare('DELETE FROM item_topics').run();
    const insert = this.db.prepare('INSERT OR REPLACE INTO item_topics (item_id, topic_id, score) VALUES (?, ?, ?)');
    for (const member of members) insert.run(member.item_id, member.topic_id, member.score);
  }
}
