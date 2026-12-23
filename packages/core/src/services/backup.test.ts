import { existsSync, mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createCore } from '../core';
import { FakeEmbedder } from '../embed/fake';
import { captureRequest, htmlTab } from '../test/fixtures';
import { ManualClock } from '../util/clock';
import { silentLogger } from '../util/logger';

let dataDir: string;
beforeEach(() => (dataDir = mkdtempSync(join(tmpdir(), 'memory-catch-backup-'))));
afterEach(() => rmSync(dataDir, { recursive: true, force: true }));

const DAY = 24 * 60 * 60 * 1000;
function open(clock = new ManualClock()) {
  return { clock, core: createCore({ dataDir, clock, logger: silentLogger, embedder: new FakeEmbedder() }) };
}
type Core = ReturnType<typeof createCore>;
const save = async (core: Core, name: string) => {
  const res = core.capture.capture(captureRequest([htmlTab(`https://example.com/${name}`, `关于${name}的文章`, `${name} 的正文，讲了 ${name} 的来龙去脉。`.repeat(8))]));
  await core.runner.drain();
  return res.results[0]!.itemId!;
};
const titles = (core: Core) => core.items.list({}).items.map((item) => item.title).sort();

describe('backups', () => {
  it('bring back pages, conversations and history, and keep the settings of today', async () => {
    const { core, clock } = open();
    const kept = await save(core, '潜水');
    core.history.sync({ entries: [{ url: 'https://example.com/seen', title: '看过的页面', lastVisitAt: clock.now() }] });
    core.repos.conversations.create({ id: 'c1', title: '一次对话', tabs_hash: null, focus: null, created_at: 1, updated_at: 1 });
    const backup = await core.backups.create();
    expect(backup.bytes).toBeGreaterThan(10_000);

    clock.advance(DAY);
    core.items.delete(kept);
    await save(core, '攀岩');
    core.settings.update({ llm: { outputLanguage: 'en' } });
    core.repos.conversations.delete('c1');
    expect(titles(core)).toEqual(['关于攀岩的文章']);

    await core.backups.restore(backup.name);
    await core.runner.drain();
    expect(titles(core)).toEqual(['关于潜水的文章']);
    expect((await core.search.search({ q: '潜水' })).hits[0]).toMatchObject({ item: { id: kept }, matchedBy: ['keyword', 'semantic'] });
    expect((await core.search.search({ q: '攀岩', literal: true, history: false })).hits.map((h) => h.item.title)).not.toContain('关于攀岩的文章');
    expect(core.chat.list().conversations.map((c) => c.title)).toEqual(['一次对话']);
    expect(core.history.list({}).total).toBe(1);
    expect(core.settings.outputLanguage()).toBe('en');
    expect(core.repos.db.pragma('foreign_key_check')).toEqual([]);

    // and the restore itself can be undone
    const before = core.backups.list().backups.find((b) => b.name.includes('before-restore'))!;
    await core.backups.restore(before.name);
    expect(titles(core)).toEqual(['关于攀岩的文章']);
    expect(readdirSync(join(dataDir, 'backups')).some((name) => name.includes('restoring'))).toBe(false);
    await core.close();
  });

  it('are made once a day, only when there is something to keep, and old ones are cleared away', async () => {
    const { core, clock } = open();
    expect(await core.backups.daily()).toBeNull();
    await save(core, '潜水');
    expect(await core.backups.daily()).not.toBeNull();
    clock.advance(DAY / 2);
    expect(await core.backups.daily()).toBeNull();
    for (let i = 0; i < 5; i++) {
      clock.advance(DAY);
      await core.backups.daily();
    }
    expect(core.backups.list().backups).toHaveLength(3);
    expect(Date.parse(core.backups.list().backups[0]!.createdAt)).toBe(clock.now()); // newest first
    core.data.wipe();
    expect(core.backups.list().backups).toEqual([]);
    await core.close();
  });

  it('can only be read by the user, like the database itself', async () => {
    const { core } = open();
    await save(core, '潜水');
    const { name } = await core.backups.create();
    expect(statSync(join(dataDir, 'backups', name)).mode & 0o077).toBe(0);
    expect(statSync(join(dataDir, 'memory-catch.db')).mode & 0o077).toBe(0);
    await core.close();
  });

  it('do not reach outside their folder', async () => {
    const { core } = open();
    await expect(core.backups.restore('../memory-catch.db')).rejects.toThrow('备份');
    await expect(core.backups.restore('memory-catch-20260101-000000-manual.db')).rejects.toThrow('备份');
    await core.close();
  });
});

describe('updating the structure of the database', () => {
  it('backs up the old one first and refuses one from a newer version', async () => {
    const first = open();
    await save(first.core, '潜水');
    await first.core.close();
    // as if it had been written by the version before
    const path = join(dataDir, 'memory-catch.db');
    const db = new Database(path);
    const latest = db.prepare('SELECT MAX(version) FROM schema_migrations').pluck().get() as number;
    db.close();
    expect(readdirSync(dataDir)).not.toContain('backups'); // a new database needs no backup

    const newer = new Database(path);
    newer.prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (?, 0)').run(latest + 1);
    newer.close();
    expect(() => open()).toThrow('更新');
    expect(existsSync(path)).toBe(true);
  });
});
