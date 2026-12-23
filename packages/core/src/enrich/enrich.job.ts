import type { ItemMeta } from '@memory-catch/contract';
import type { CoreContext } from '../context';
import { DeferJob, LOW_PRIORITY, PermanentJobError, type JobHandler } from '../jobs/types';
import { LlmError } from '../llm/errors';
import { isOutage } from '../llm/health';
import type { LlmProvider } from '../llm/provider';
import type { LlmClient, LlmMessage } from '../llm/types';
import { parseJson, type ItemRow } from '../repo/rows';
import type { CaptureService } from '../services/capture.service';
import type { SessionsService } from '../services/sessions.service';
import type { SettingsService } from '../services/settings.service';
import { errorMessage } from '../util/errors';
import { isPlaceholderTitle } from '../capture/heuristics';
import { parseEnrichment, type Enrichment } from './parse';
import { enrichSystemPrompt, enrichUserPrompt, REPAIR_PROMPT, sessionNameSystemPrompt, type EnrichInput } from './prompt';

interface PipelineDeps {
  ctx: CoreContext;
  llm: LlmProvider;
  settings: SettingsService;
  capture: CaptureService;
}

const SHORT_TEXT_CHARS = 3_000;
/** Minimum wait before trying an unreachable model again from a queued job. */
const OUTAGE_RETRY_MS = 10_000;

/** While the model is unreachable, background jobs wait (without using up their retries) until it is back. */
function waitForModel(llm: LlmProvider, client: LlmClient): DeferJob | null {
  const wait = llm.health?.waitMs(client.providerKey) ?? 0;
  return wait > 0 ? new DeferJob(wait + Math.round(Math.random() * 2_000), '等待模型恢复') : null;
}

function asJobError(error: unknown): Error {
  if (error instanceof LlmError && error.permanent) return new PermanentJobError(error.message);
  return error instanceof Error ? error : new Error(String(error));
}

/** Small local models have short context windows; their "too long" errors deserve a shorter retry. */
function contextTooLong(error: unknown): boolean {
  return error instanceof LlmError && error.code !== 'auth' && /context|token|too long|too large|length|maximum|exceed|上下文|超出|过长/i.test(error.detail ?? error.message);
}

async function enrichOnce(llm: LlmClient, system: string, input: EnrichInput): Promise<Enrichment> {
  let messages: LlmMessage[] = [{ role: 'user', content: enrichUserPrompt(input) }];
  let first;
  try {
    first = await llm.complete({ system, messages, maxTokens: 1500 });
  } catch (error) {
    if (!contextTooLong(error)) throw error;
    messages = [{ role: 'user', content: enrichUserPrompt(input, SHORT_TEXT_CHARS) }];
    first = await llm.complete({ system, messages, maxTokens: 1500 });
  }
  try {
    return parseEnrichment(first.text);
  } catch {
    // one repair round: show the model its own output and ask for JSON only
    const second = await llm.complete({
      system,
      messages: [...messages, { role: 'assistant', content: first.text || '（空）' }, { role: 'user', content: REPAIR_PROMPT }],
      maxTokens: 1500,
    });
    try {
      return parseEnrichment(second.text);
    } catch (error) {
      throw new PermanentJobError(`模型输出无法解析：${errorMessage(error)}`);
    }
  }
}

/** Only accept a model title when it is a cleanup of the current one (never an invented title). */
function acceptTitle(current: string, proposed: string | undefined): string | undefined {
  if (!proposed || proposed === current) return undefined;
  const normalize = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();
  return normalize(current).includes(normalize(proposed)) && proposed.length >= 4 ? proposed : undefined;
}

export function createEnrichHandler({ ctx, llm, settings, capture }: PipelineDeps): JobHandler {
  return {
    type: 'enrich',
    lane: 'llm',
    async run({ job, payload }) {
      const itemId = job.item_id;
      if (itemId === null) return;
      const { repos, clock, scheduler } = ctx;
      const row = repos.items.getRow(itemId);
      if (!row) return;
      if (row.extract_state === 'pending' || row.extract_state === 'running') {
        throw new DeferJob(20_000, '等待正文抽取完成');
      }
      const client = llm.background();
      if (!client) {
        repos.items.update(itemId, { enrich_state: 'skipped', updated_at: clock.now() });
        capture.emitItems([itemId]);
        return;
      }
      const contentHash = row.text_hash ?? 'no-text';
      if (!payload.force && row.enrich_state === 'done' && row.enriched_hash === contentHash) return;
      if (row.origin !== 'manual' && !payload.force && !settings.captureSettings().understandAuto) {
        // remembered while reading, or imported: stays on this machine (searchable by words and meaning), no model call
        repos.items.update(itemId, { enrich_state: 'skipped', updated_at: clock.now() });
        capture.emitItems([itemId]);
        return;
      }
      if (!row.text && isPlaceholderTitle(row.title, row.url)) {
        // no text and no real title (the page never loaded): the model could only guess from the URL
        repos.items.update(itemId, { enrich_state: 'skipped', updated_at: clock.now() });
        capture.emitItems([itemId]);
        return;
      }
      const outage = waitForModel(llm, client);
      if (outage) {
        if (row.enrich_state !== 'pending') {
          repos.items.update(itemId, { enrich_state: 'pending' });
          capture.emitItems([itemId]);
        }
        throw outage;
      }

      repos.items.update(itemId, { enrich_state: 'running' });
      capture.emitItems([itemId]);
      let result: Enrichment;
      try {
        result = await enrichOnce(
          client,
          enrichSystemPrompt(settings.outputLanguage()),
          {
            title: row.title,
            url: row.url,
            domain: row.domain,
            meta: parseJson<ItemMeta>(row.meta, {}),
            note: row.note,
            text: row.text,
            existingTags: repos.items.topTags(40),
          },
        );
      } catch (error) {
        if (isOutage(error)) {
          // not this page's fault: wait for the model instead of failing the page
          repos.items.update(itemId, { enrich_state: 'pending', last_error: `暂时连不上模型，恢复后会自动继续：${errorMessage(error)}` });
          capture.emitItems([itemId]);
          throw waitForModel(llm, client) ?? new DeferJob(OUTAGE_RETRY_MS, '等待模型恢复');
        }
        const jobError = asJobError(error);
        if (!(jobError instanceof PermanentJobError)) {
          // will be retried: show it as waiting, not as running
          repos.items.update(itemId, { enrich_state: 'pending', last_error: `暂时失败，稍后自动重试：${errorMessage(jobError)}` });
          capture.emitItems([itemId]);
        }
        throw jobError;
      }
      applyEnrichment(ctx, row, result, contentHash);
      // title-only items: re-index with the new summary; others: refresh the card (summary, tags, keywords)
      scheduler.schedule(row.text ? 'card' : 'embed', { itemId, priority: row.origin === 'import' ? LOW_PRIORITY : undefined });
      capture.emitItems([itemId]);
    },
    onFailed(job, error) {
      const itemId = job.item_id;
      if (itemId === null || !ctx.repos.items.getSummaryRow(itemId)) return;
      ctx.repos.items.update(itemId, { enrich_state: 'failed', last_error: errorMessage(error) });
      capture.emitItems([itemId]);
    },
  };
}

function applyEnrichment(ctx: CoreContext, row: ItemRow, result: Enrichment, contentHash: string): void {
  const { repos, clock } = ctx;
  repos.db.transaction(() => {
    repos.items.update(row.id, {
      summary: result.summary,
      kind: row.kind ?? result.kind,
      key_points: JSON.stringify(result.keyPoints),
      keywords: JSON.stringify(result.keywords),
      lang: row.lang ?? result.language ?? null,
      ...(acceptTitle(row.title, result.title) ? { title: result.title } : {}),
      enrich_state: 'done',
      enriched_hash: contentHash,
      // an extraction failure stays visible: it explains why there is no full text
      ...(row.extract_state === 'failed' ? {} : { last_error: null }),
      updated_at: clock.now(),
    });
    repos.items.setAiTags(row.id, result.tags);
    repos.items.syncFts(row.id);
  })();
}

const NAME_WAIT_MS = 3 * 60_000;

export function createSessionNameHandler(deps: PipelineDeps & { sessions: SessionsService }): JobHandler {
  const { ctx, llm, settings, sessions } = deps;
  return {
    type: 'name_session',
    lane: 'llm',
    async run({ job }) {
      const sessionId = job.session_id;
      if (sessionId === null) return;
      const { repos, clock } = ctx;
      const session = repos.sessions.get(sessionId);
      if (!session || session.name_source !== 'none' || session.item_count < 2) return;
      const client = llm.background();
      if (!client) return;
      const outage = waitForModel(llm, client);
      if (outage) throw outage;
      const items = repos.items.summaries(repos.sessions.itemIds(sessionId, 30));
      const waiting = items.some((i) => i.processing.enrich === 'pending' || i.processing.enrich === 'running');
      if (waiting && clock.now() - job.created_at < NAME_WAIT_MS) throw new DeferJob(15_000, '等待条目理解完成');
      const lines = items.map((i) => `- ${i.title}${i.summary ? `：${i.summary}` : ''}`).join('\n');
      let text: string;
      try {
        text = (
          await client.complete({
            system: sessionNameSystemPrompt(settings.outputLanguage()),
            messages: [{ role: 'user', content: lines }],
            maxTokens: 60,
          })
        ).text;
      } catch (error) {
        if (isOutage(error)) throw waitForModel(llm, client) ?? new DeferJob(OUTAGE_RETRY_MS, '等待模型恢复');
        throw asJobError(error);
      }
      const name = text
        .split('\n')[0]!
        .replace(/^["'“”「『《]+|["'“”」』》。.!！]+$/g, '')
        .trim()
        .slice(0, 40);
      if (name && repos.sessions.get(sessionId)?.name_source === 'none') sessions.rename(sessionId, name, 'ai');
    },
  };
}
