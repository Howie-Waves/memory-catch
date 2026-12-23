import { z } from 'zod';

export const EmbedderState = z.enum(['off', 'idle', 'loading', 'ready', 'error']);
export type EmbedderState = z.infer<typeof EmbedderState>;

export const EmbedderStatus = z.object({
  mode: z.enum(['local', 'openai', 'off', 'fake']),
  state: EmbedderState,
  model: z.string().nullable(),
  /** 0..1 while downloading a local model */
  progress: z.number().nullable(),
  message: z.string().nullable(),
});
export type EmbedderStatus = z.infer<typeof EmbedderStatus>;

export const JobsStatus = z.object({
  queued: z.number().int(),
  running: z.number().int(),
  failed: z.number().int(),
});
export type JobsStatus = z.infer<typeof JobsStatus>;

export const Health = z.object({
  ok: z.literal(true),
  name: z.literal('memory-catch'),
  version: z.string(),
  apiVersion: z.literal('v1'),
  llm: z.object({
    configured: z.boolean(),
    model: z.string().nullable(),
    fake: z.boolean(),
    /** False while the model can't be reached (background understanding waits and resumes by itself). */
    reachable: z.boolean(),
  }),
  embedder: EmbedderStatus,
  items: z.number().int(),
});
export type Health = z.infer<typeof Health>;

export const Stats = z.object({
  items: z.object({ total: z.number().int(), active: z.number().int(), archived: z.number().int() }),
  sessions: z.number().int(),
  capturedThisWeek: z.number().int(),
  /** Tabs the extension closed after catching them (local-only metric). */
  tabsClosed: z.number().int(),
  /** How many times saved items were reopened from Memory-Catch. */
  opens: z.number().int(),
  jobs: JobsStatus,
  llmConfigured: z.boolean(),
  embedder: EmbedderStatus,
  /** Pages in the browsing-history mirror. */
  history: z.number().int(),
  topics: z.number().int(),
  /** When the browser extension last talked to the service. */
  extensionSeenAt: z.string().nullable(),
});
export type Stats = z.infer<typeof Stats>;

export const UsageTotals = z.object({
  calls: z.number().int(),
  inputTokens: z.number().int(),
  outputTokens: z.number().int(),
});
export type UsageTotals = z.infer<typeof UsageTotals>;

/** Usage split by what the model was used for: chat answers, or background understanding of saved pages. */
export const UsagePeriod = z.object({ chat: UsageTotals, background: UsageTotals });
export type UsagePeriod = z.infer<typeof UsagePeriod>;

export const UsageReport = z.object({
  today: UsagePeriod,
  last7Days: UsagePeriod,
  last30Days: UsagePeriod,
  /** Last 30 days per model, busiest first. */
  byModel: z.array(UsageTotals.extend({ model: z.string() })),
});
export type UsageReport = z.infer<typeof UsageReport>;
