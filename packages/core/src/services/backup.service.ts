import { existsSync, mkdirSync, readdirSync, rmSync, statfsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { Backup, BackupsResponse } from '@memory-catch/contract';
import Database from 'better-sqlite3';
import type { CoreContext } from '../context';
import { restrictToOwner, type Db } from '../db/database';
import { LATEST_VERSION, migrate, schemaVersion } from '../db/migrations';
import { toIso } from '../util/clock';
import { AppError, badRequest, conflict, errorMessage, notFound } from '../util/errors';

type Reason = 'auto' | 'manual' | 'before-update' | 'before-restore';

/** How many backups of each sort are kept; older ones are deleted. */
const KEEP: Record<Reason, number> = { auto: 3, manual: 5, 'before-update': 1, 'before-restore': 2 };
const DAY_MS = 24 * 60 * 60 * 1000;
const NAME = /^memory-catch-(\d{8})-(\d{6})-([a-z-]+)\.db$/;
/** Free disk space that must remain after a backup. */
const SPARE_BYTES = 500 * 1024 * 1024;

/** What is restored. Settings, connected extensions and the record of model usage stay as they are today. */
const TABLES = ['sessions', 'items', 'item_tags', 'captures', 'chunks', 'conversations', 'messages', 'history', 'topics', 'item_topics'];
const FTS_TABLES: Record<string, string[]> = {
  items_fts: ['title', 'summary', 'keywords', 'tags', 'note', 'url'],
  chunks_fts: ['text'],
  history_fts: ['title', 'url'],
};

function fileName(now: number, reason: Reason): string {
  const stamp = toIso(now).replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
  return `memory-catch-${stamp}-${reason}.db`;
}

function parse(name: string): { createdAt: string; reason: Reason } | null {
  const match = NAME.exec(name);
  if (!match || !(match[3]! in KEEP)) return null;
  const [d, t] = [match[1]!, match[2]!];
  return { createdAt: `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}T${t.slice(0, 2)}:${t.slice(2, 4)}:${t.slice(4)}.000Z`, reason: match[3] as Reason };
}

function list(dir: string): (Backup & { reason: Reason })[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .flatMap((name) => {
      const parsed = parse(name);
      return parsed ? [{ name, createdAt: parsed.createdAt, reason: parsed.reason, bytes: statSync(join(dir, name)).size }] : [];
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.name.localeCompare(a.name));
}

function prune(dir: string): void {
  const seen: Partial<Record<Reason, number>> = {};
  for (const backup of list(dir)) {
    const count = (seen[backup.reason] = (seen[backup.reason] ?? 0) + 1);
    if (count > KEEP[backup.reason]) rmSync(join(dir, backup.name), { force: true });
  }
}

/** A copy of the database as it is right now, written at once (used before anything that changes a lot). */
export function snapshot(db: Db, dir: string, now: number, reason: Reason): string {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const name = fileName(now, reason);
  const path = join(dir, name);
  rmSync(path, { force: true });
  db.prepare('VACUUM INTO ?').run(path);
  restrictToOwner(path);
  prune(dir);
  return name;
}

export interface BackupHooks {
  /** Waits until no background work touches the data; false when that takes too long. */
  pause(): Promise<boolean>;
  /** Picks up the work again after the data has changed (or not). */
  resume(changed: boolean): void;
}

/** Copies of the whole database on this computer: one a day, and before anything drastic. */
export class BackupService {
  private running: Promise<Backup> | null = null;

  constructor(
    private readonly ctx: CoreContext,
    private readonly dir: string,
    private readonly hooks: BackupHooks,
  ) {}

  list(): BackupsResponse {
    return { backups: list(this.dir).map(({ name, createdAt, bytes }) => ({ name, createdAt, bytes })), dir: this.dir };
  }

  /** Makes today's backup unless there is a recent one. Never throws: it runs unattended. */
  async daily(): Promise<Backup | null> {
    try {
      const newest = list(this.dir).find((backup) => backup.reason === 'auto');
      if (newest && this.ctx.clock.now() - Date.parse(newest.createdAt) < DAY_MS) return null;
      if (!this.ctx.repos.items.countByStatus().total && !this.ctx.repos.history.count()) return null;
      return await this.create('auto');
    } catch (error) {
      this.ctx.logger.warn(`自动备份没有成功：${errorMessage(error)}`);
      return null;
    }
  }

  /** Copies the database while it stays in use. */
  create(reason: 'auto' | 'manual' = 'manual'): Promise<Backup> {
    this.running ??= this.write(reason).finally(() => (this.running = null));
    return this.running;
  }

  private async write(reason: Reason): Promise<Backup> {
    const { repos, clock } = this.ctx;
    mkdirSync(this.dir, { recursive: true, mode: 0o700 });
    const size = (repos.db.pragma('page_count', { simple: true }) as number) * (repos.db.pragma('page_size', { simple: true }) as number);
    const disk = statfsSync(this.dir);
    if (disk.bavail * disk.bsize < size + SPARE_BYTES) throw new AppError('conflict', '磁盘空间不够，没有备份');
    const name = fileName(clock.now(), reason);
    const path = join(this.dir, name);
    rmSync(path, { force: true });
    await repos.db.backup(path);
    restrictToOwner(path);
    prune(this.dir);
    return { name, createdAt: parse(name)!.createdAt, bytes: statSync(path).size };
  }

  /** Deletes every backup (part of wiping all data). */
  clear(): void {
    for (const backup of list(this.dir)) rmSync(join(this.dir, backup.name), { force: true });
  }

  /** Brings back pages, conversations and history from a backup, after saving how things are now. */
  async restore(name: string): Promise<void> {
    const path = join(this.dir, name);
    if (!parse(name) || !existsSync(path)) throw notFound('这个备份');
    if (!(await this.hooks.pause())) {
      this.hooks.resume(false);
      throw conflict('后台任务还没停下来，请过一分钟再试');
    }
    let changed = false;
    const copy = `${path}.restoring`;
    try {
      const { db } = this.ctx.repos;
      // work on a copy: an old backup first has to be brought to today's structure (and saving how things are
      // now may clear away the very backup that is being restored)
      const source = new Database(path, { readonly: true });
      try {
        if (schemaVersion(source) > LATEST_VERSION) throw badRequest('这个备份来自更新的版本，请先更新程序');
        rmSync(copy, { force: true });
        source.prepare('VACUUM INTO ?').run(copy);
      } finally {
        source.close();
      }
      const upgraded = new Database(copy);
      try {
        migrate(upgraded);
      } finally {
        upgraded.close();
      }
      snapshot(db, this.dir, this.ctx.clock.now(), 'before-restore');
      copyTables(db, copy);
      changed = true;
    } finally {
      for (const file of [copy, `${copy}-wal`, `${copy}-shm`, `${copy}-journal`]) rmSync(file, { force: true });
      this.hooks.resume(changed);
    }
  }
}

function copyTables(db: Db, from: string): void {
  db.prepare('ATTACH DATABASE ? AS restored').run(from);
  db.pragma('foreign_keys = OFF');
  try {
    db.transaction(() => {
      db.exec('DELETE FROM jobs');
      // triggers keep the search tables in step with the rows; here both are replaced as a whole
      for (const table of [...TABLES].reverse()) db.exec(`DELETE FROM main.${table}`);
      for (const table of Object.keys(FTS_TABLES)) db.exec(`DELETE FROM main.${table}`);
      for (const table of TABLES) {
        const columns = (db.prepare(`SELECT name FROM pragma_table_info(?)`).pluck().all(table) as string[]).join(', ');
        db.exec(`INSERT INTO main.${table} (${columns}) SELECT ${columns} FROM restored.${table}`);
      }
      for (const [table, columns] of Object.entries(FTS_TABLES)) {
        const names = columns.join(', ');
        db.exec(`INSERT INTO main.${table} (rowid, ${names}) SELECT rowid, ${names} FROM restored.${table}`);
      }
    })();
  } finally {
    db.pragma('foreign_keys = ON');
    db.exec('DETACH DATABASE restored');
  }
}
