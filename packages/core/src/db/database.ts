import Database from 'better-sqlite3';
import { migrate } from './migrations';

export type Db = Database.Database;

/** Opens (and migrates) the SQLite database. Use ':memory:' in tests. */
export function openDatabase(path: string): Db {
  const db = new Database(path);
  if (path !== ':memory:') db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');
  db.pragma('synchronous = NORMAL');
  migrate(db);
  return db;
}

/** Builds `?, ?, ?` for an IN clause. */
export function placeholders(count: number): string {
  return Array.from({ length: count }, () => '?').join(', ');
}
