import { existsSync, renameSync } from 'node:fs';
import { join, resolve } from 'node:path';
import Database from 'better-sqlite3';
import { toIso } from '../src/util/clock';

/** The folder `pnpm start:demo` uses. It holds nothing but demo data, so it may be filled again. */
export const DEMO_FOLDER = resolve(import.meta.dirname, '../../../.demo-data');

/**
 * Makes room for a new demo library. An earlier one in the demo folder is kept under another name (nothing is deleted, and the
 * downloaded model beside it stays); data in any other folder is left alone.
 * Returns where the earlier library went, or null when there was none.
 */
export function makeRoom(home: string, now: number, demoFolder = DEMO_FOLDER): string | null {
  const file = join(home, 'memory-catch.db');
  if (!existsSync(file)) return null;
  if (resolve(home) !== resolve(demoFolder)) throw new Error(`这个文件夹里已经有数据了，没有动它：${home}\n请换一个空文件夹。`);
  const db = new Database(file, { timeout: 200 });
  try {
    db.pragma('journal_mode = DELETE'); // folds the -wal file into the database, and is refused while a service has it open
  } catch {
    throw new Error('演示服务还开着。请先停掉它（在它的终端里按 Ctrl+C），再运行一次。');
  } finally {
    db.close();
  }
  const earlier = join(home, `memory-catch-old-${toIso(now).replace(/\D/g, '').slice(0, 14)}.db`);
  renameSync(file, earlier);
  return earlier;
}
