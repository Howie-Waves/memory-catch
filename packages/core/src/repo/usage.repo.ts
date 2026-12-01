import type { Db } from '../db/database';

export interface UsageRow {
  day: string;
  slot: string;
  model: string;
  calls: number;
  inputTokens: number;
  outputTokens: number;
}

/** Model calls and tokens per local day, slot and model. */
export class UsageRepo {
  constructor(private readonly db: Db) {}

  record(day: string, slot: string, model: string, tokens: { inputTokens: number; outputTokens: number } | undefined): void {
    this.db
      .prepare(
        `INSERT INTO llm_usage (day, slot, model, calls, input_tokens, output_tokens) VALUES (?, ?, ?, 1, ?, ?)
         ON CONFLICT(day, slot, model) DO UPDATE SET calls = calls + 1,
           input_tokens = input_tokens + excluded.input_tokens, output_tokens = output_tokens + excluded.output_tokens`,
      )
      .run(day, slot, model, Math.max(0, Math.round(tokens?.inputTokens ?? 0)), Math.max(0, Math.round(tokens?.outputTokens ?? 0)));
  }

  /** Rows for `day` and later (days are YYYY-MM-DD, so they sort as text). */
  since(day: string): UsageRow[] {
    return this.db
      .prepare(
        `SELECT day, slot, model, calls, input_tokens AS inputTokens, output_tokens AS outputTokens
         FROM llm_usage WHERE day >= ? ORDER BY day`,
      )
      .all(day) as UsageRow[];
  }
}
