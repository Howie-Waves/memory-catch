import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { makeRoom } from './demo-folder';

const NOW = Date.parse('2026-12-23T10:15:30Z');

describe('making room for new demo data', () => {
  let home: string;
  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), 'memory-catch-demo-'));
  });
  afterEach(() => rmSync(home, { recursive: true, force: true }));

  /** A library with one row that has only reached the -wal file, as after a service that did not stop in good order. */
  function library(): Database.Database {
    const db = new Database(join(home, 'memory-catch.db'));
    db.pragma('journal_mode = WAL');
    db.exec("CREATE TABLE note (text TEXT); INSERT INTO note VALUES ('kept')");
    return db;
  }

  it('has nothing to do in an empty folder', () => {
    expect(makeRoom(home, NOW, home)).toBeNull();
  });

  it('keeps the earlier demo library under another name, and the model beside it', () => {
    library().close();
    mkdirSync(join(home, 'models'));
    writeFileSync(join(home, 'models', 'model.onnx'), 'downloaded');
    const earlier = makeRoom(home, NOW, home);
    expect(earlier).toBe(join(home, 'memory-catch-old-20261223101530.db'));
    expect(readdirSync(home).sort()).toEqual(['memory-catch-old-20261223101530.db', 'models']);
    const db = new Database(earlier!, { readonly: true });
    expect(db.prepare('SELECT text FROM note').pluck().all()).toEqual(['kept']);
    db.close();
  });

  it('does not pull the library away from a service that is running', () => {
    const running = library();
    expect(() => makeRoom(home, NOW, home)).toThrow('演示服务还开着');
    running.exec("INSERT INTO note VALUES ('still works')");
    expect(running.prepare('SELECT COUNT(*) FROM note').pluck().get()).toBe(2);
    running.close();
    expect(readdirSync(home)).toEqual(['memory-catch.db']);
  });

  it('never touches data anywhere else', () => {
    library().close();
    expect(() => makeRoom(home, NOW)).toThrow('没有动它');
    expect(readdirSync(home)).toEqual(['memory-catch.db']);
  });
});
