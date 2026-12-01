import {
  ListSessionsQuery,
  type ListSessionsResponse,
  type Session,
  type SessionDetail,
  type SessionNameSource,
  type SessionSource,
} from '@memory-catch/contract';
import type { CoreContext } from '../context';
import { parseDateBound } from '../repo/filters';
import type { SessionListRow } from '../repo/sessions.repo';
import { toIso } from '../util/clock';
import { notFound } from '../util/errors';

function decodeCursor(value: string | undefined): { createdAt: number; id: number } | undefined {
  if (!value) return undefined;
  const [a, b] = value.split('_').map(Number);
  return Number.isFinite(a) && Number.isFinite(b) ? { createdAt: a!, id: b! } : undefined;
}

export class SessionsService {
  constructor(private readonly ctx: CoreContext) {}

  list(input: unknown): ListSessionsResponse {
    const query = ListSessionsQuery.parse(input);
    const rows = this.ctx.repos.sessions.list({
      before: decodeCursor(query.cursor),
      limit: query.limit + 1,
      from: parseDateBound(query.from, 'start'),
      to: parseDateBound(query.to, 'end'),
    });
    const page = rows.slice(0, query.limit);
    const last = page.at(-1);
    return {
      sessions: page.map((row) => this.toSession(row, query.previewSize)),
      nextCursor: rows.length > query.limit && last ? `${last.created_at}_${last.id}` : null,
    };
  }

  get(id: number): SessionDetail {
    const row = this.ctx.repos.sessions.get(id);
    if (!row) throw notFound('收纳批次');
    const { preview: _preview, ...base } = this.toSession(row, 0);
    return { ...base, items: this.ctx.repos.items.summaries(this.ctx.repos.sessions.itemIds(id)) };
  }

  rename(id: number, name: string, source: 'user' | 'ai' = 'user'): SessionDetail {
    if (!this.ctx.repos.sessions.get(id)) throw notFound('收纳批次');
    this.ctx.repos.sessions.rename(id, name.trim().slice(0, 200), source);
    this.ctx.bus.emit({ type: 'session.updated', sessionId: id });
    return this.get(id);
  }

  private toSession(row: SessionListRow, previewSize: number): Session {
    return {
      id: row.id,
      name: row.name,
      nameSource: row.name_source as SessionNameSource,
      source: row.source as SessionSource,
      createdAt: toIso(row.created_at),
      itemCount: row.item_count,
      // archived items stay reachable on the session page but leave the library timeline
      preview: previewSize
        ? this.ctx.repos.items
            .summaries(this.ctx.repos.sessions.itemIds(row.id, previewSize * 4))
            .filter((item) => item.status === 'active')
            .slice(0, previewSize)
        : [],
    };
  }
}
