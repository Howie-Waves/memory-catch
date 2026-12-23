import { createHash, timingSafeEqual } from 'node:crypto';
import type { ConnectedExtension, PairingStatus } from '@memory-catch/contract';
import type { CoreContext } from '../context';
import { toIso } from '../util/clock';
import { badRequest, notFound } from '../util/errors';

/** "Last seen" is written at most this often: an extension talks to the service all the time. */
const SEEN_EVERY_MS = 60_000;
/** Extensions waiting for an answer are forgotten after a while (they ask again when they are still there). */
const WAITING_MS = 24 * 60 * 60 * 1000;
const MAX_WAITING = 20;

interface ExtensionRow {
  id: string;
  secret_hash: string;
  browser: string | null;
  allowed: number;
  since: number;
  last_seen_at: number | null;
}

interface Waiting {
  secretHash: string | null;
  browser: string | null;
  since: number;
  seenAt: number;
}

export interface ExtensionCaller {
  /** From the Origin header, when the browser sent one. A page or another extension cannot fake it. */
  originId: string | null;
  /** `<extension id>.<secret>` from the extension itself. */
  token: string | null;
  userAgent?: string | null;
}

const hash = (secret: string) => createHash('sha256').update(secret).digest('hex');
const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
/** The same extension has the same id in every browser of a computer: a bit of its secret tells them apart. */
const handle = (extensionId: string, secretHash: string | null) => `${extensionId}.${secretHash?.slice(0, 8) ?? 'old'}`;

/** Which browser extensions may use the service (see the contract for the rules). */
export class PairingService {
  private readonly waiting = new Map<string, Waiting>();
  private lastSeen: number | null = null;

  constructor(private readonly ctx: CoreContext) {}

  /** Whether a request made by a browser extension may go ahead. */
  allows(caller: ExtensionCaller): boolean {
    const known = this.rows();
    const { id, secret } = parseToken(caller.token);
    const now = this.ctx.clock.now();
    const browser = browserName(caller.userAgent);
    if (!id || !secret || (caller.originId !== null && caller.originId !== id)) {
      // versions before 0.2 do not introduce themselves: they work until one that does has been accepted
      if (!caller.token && !known.length) {
        this.lastSeen = now;
        return true;
      }
      if (caller.originId) this.wait(handle(caller.originId, null), { secretHash: null, browser, now });
      return false;
    }
    const secretHash = hash(secret);
    const key = handle(id, secretHash);
    const row = known.find((extension) => extension.id === key);
    if (row && same(row.secret_hash, secretHash)) {
      if (row.allowed) this.touch(row, now);
      return row.allowed === 1;
    }
    if (!known.length) {
      this.store(key, { secretHash, browser, allowed: true, now });
      this.lastSeen = now;
      this.ctx.logger.info(`浏览器扩展已连接：${browser ?? id}`);
      return true;
    }
    this.wait(key, { secretHash, browser, now });
    return false;
  }

  status(): PairingStatus {
    const now = this.ctx.clock.now();
    for (const [id, { seenAt }] of this.waiting) if (now - seenAt > WAITING_MS) this.waiting.delete(id);
    const waiting = [...this.waiting].map(
      ([id, w]): ConnectedExtension => ({ id, browser: w.browser, state: 'waiting', since: toIso(w.since), lastSeenAt: toIso(w.seenAt), outdated: w.secretHash === null }),
    );
    const known = this.rows().map(
      (row): ConnectedExtension => ({
        id: row.id,
        browser: row.browser,
        state: row.allowed ? 'allowed' : 'blocked',
        since: toIso(row.since),
        lastSeenAt: row.last_seen_at === null ? null : toIso(row.last_seen_at),
        outdated: false,
      }),
    );
    return { extensions: [...waiting.reverse(), ...known.filter((e) => e.state === 'allowed'), ...known.filter((e) => e.state === 'blocked')] };
  }

  /** The user's answer to an extension that asked to connect, or a change of mind about one that is known. */
  answer(id: string, allow: boolean): PairingStatus {
    const request = this.waiting.get(id);
    const now = this.ctx.clock.now();
    if (request) {
      this.waiting.delete(id);
      if (request.secretHash) this.store(id, { secretHash: request.secretHash, browser: request.browser, allowed: allow, now });
      else if (allow) throw badRequest('这个扩展版本太旧，没有说明自己是谁。请先更新它');
    } else {
      const { changes } = this.ctx.repos.db.prepare('UPDATE extensions SET allowed = ?, since = ? WHERE id = ?').run(allow ? 1 : 0, now, id);
      if (!changes) throw notFound('这个扩展');
    }
    this.changed();
    return this.status();
  }

  /** Forgets an extension: when it is still there, it has to ask again. */
  remove(id: string): PairingStatus {
    const { changes } = this.ctx.repos.db.prepare('DELETE FROM extensions WHERE id = ?').run(id);
    if (!this.waiting.delete(id) && !changes) throw notFound('这个扩展');
    this.changed();
    return this.status();
  }

  /** Extension ids that may show the interface inside their own pages; empty while none is known. */
  allowedIds(): string[] {
    return [...new Set(this.rows().flatMap((row) => (row.allowed ? [row.id.split('.')[0]!] : [])))];
  }

  /** When any extension last talked to the service. */
  lastSeenAt(): string | null {
    const latest = Math.max(this.lastSeen ?? 0, ...this.rows().map((row) => row.last_seen_at ?? 0));
    return latest ? toIso(latest) : null;
  }

  private rows(): ExtensionRow[] {
    return this.ctx.repos.db.prepare('SELECT * FROM extensions ORDER BY since').all() as ExtensionRow[];
  }

  private store(id: string, opts: { secretHash: string; browser: string | null; allowed: boolean; now: number }): void {
    this.ctx.repos.db
      .prepare('INSERT OR REPLACE INTO extensions (id, secret_hash, browser, allowed, since, last_seen_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(id, opts.secretHash, opts.browser, opts.allowed ? 1 : 0, opts.now, opts.allowed ? opts.now : null);
    this.changed();
  }

  private touch(row: ExtensionRow, now: number): void {
    this.lastSeen = now;
    if (row.last_seen_at !== null && now - row.last_seen_at < SEEN_EVERY_MS) return;
    this.ctx.repos.db.prepare('UPDATE extensions SET last_seen_at = ? WHERE id = ?').run(now, row.id);
  }

  private wait(id: string, opts: { secretHash: string | null; browser: string | null; now: number }): void {
    const known = this.waiting.get(id);
    this.waiting.set(id, { secretHash: opts.secretHash, browser: opts.browser, since: known?.since ?? opts.now, seenAt: opts.now });
    if (this.waiting.size > MAX_WAITING) this.waiting.delete(this.waiting.keys().next().value!);
    if (known) return;
    this.ctx.logger.warn(`一个还没允许的浏览器扩展想连接：${opts.browser ?? id}（在「设置」里可以允许它）`);
    this.changed();
  }

  private changed(): void {
    this.ctx.bus.emit({ type: 'extensions.changed' });
  }
}

/** Splits `<extension id>.<secret>`; extension ids contain no dots. */
function parseToken(token: string | null): { id: string | null; secret: string | null } {
  const match = /^([\w-]{8,64})\.([\w-]{16,200})$/.exec(token ?? '');
  return { id: match?.[1] ?? null, secret: match?.[2] ?? null };
}

function browserName(userAgent: string | null | undefined): string | null {
  if (!userAgent) return null;
  const known: [RegExp, string][] = [
    [/\bEdg\//, 'Microsoft Edge'],
    [/\bOPR\//, 'Opera'],
    [/\bVivaldi\//, 'Vivaldi'],
    [/\bFirefox\//, 'Firefox'],
    [/\bChrome\//, 'Chrome'],
  ];
  return known.find(([pattern]) => pattern.test(userAgent))?.[1] ?? null;
}
