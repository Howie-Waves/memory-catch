import { chmodSync, existsSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import Database from 'better-sqlite3';
import { LATEST_VERSION, migrate, schemaVersion } from './migrations';

export type Db = Database.Database;

export interface OpenOptions {
  /** Called with the still unchanged database before its structure is updated by a new version. */
  beforeMigrate?: (db: Db, fromVersion: number) => void;
}

/** Only the user's own account may read the data: it holds what they read, and their API keys. */
export function restrictToOwner(path: string): void {
  for (const file of [path, `${path}-wal`, `${path}-shm`]) {
    try {
      if (existsSync(file)) chmodSync(file, 0o600);
    } catch {
      // not our file, or a file system without permissions: nothing we can do
    }
  }
}

/** Opens (and migrates) the SQLite database. Use ':memory:' in tests. */
export function openDatabase(path: string, options: OpenOptions = {}): Db {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const db = new Database(path);
  if (path !== ':memory:') {
    restrictToOwner(path); // before WAL mode: the log files inherit the permissions
    db.pragma('journal_mode = WAL');
    restrictToOwner(path);
  }
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');
  db.pragma('synchronous = NORMAL');
  const version = schemaVersion(db);
  if (version > LATEST_VERSION) {
    db.close();
    throw new Error(`这个数据库来自更新版本的 Memory-Catch（结构版本 ${version}，当前程序只认识到 ${LATEST_VERSION}）。请更新程序后再启动。`);
  }
  if (version > 0 && version < LATEST_VERSION) options.beforeMigrate?.(db, version);
  migrate(db);
  return db;
}

/** Builds `?, ?, ?` for an IN clause. */
export function placeholders(count: number): string {
  return Array.from({ length: count }, () => '?').join(', ');
}
