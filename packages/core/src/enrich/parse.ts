import { ITEM_KINDS, type ItemKind } from '@memory-catch/contract';
import { z } from 'zod';
import { extractJson } from '../llm/json';
import { dedupeTags } from '../repo/items.repo';

export interface Enrichment {
  title?: string;
  summary: string;
  kind: ItemKind;
  tags: string[];
  keywords: string[];
  keyPoints: string[];
  language?: string;
}

const stringList = z.preprocess(
  (value) => (typeof value === 'string' ? value.split(/[,，、;；]/) : value),
  z.array(z.unknown()).catch([]),
);

const Raw = z.object({
  title: z.unknown().optional(),
  summary: z.unknown(),
  kind: z.unknown().optional(),
  tags: stringList.optional(),
  keywords: stringList.optional(),
  keyPoints: stringList.optional(),
  key_points: stringList.optional(),
  language: z.unknown().optional(),
});

const str = (value: unknown): string => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '');
const list = (values: unknown[] | undefined, max: number, maxLength: number) =>
  (values ?? []).map(str).filter(Boolean).map((v) => v.slice(0, maxLength)).slice(0, max);

/** Parses and normalises model output; tolerant of fences, prose, snake_case and comma-separated lists. */
export function parseEnrichment(text: string): Enrichment {
  const raw = Raw.parse(extractJson(text));
  const summary = str(raw.summary).slice(0, 400);
  if (!summary) throw new Error('缺少 summary 字段');
  const kind = str(raw.kind).toLowerCase();
  return {
    title: str(raw.title).slice(0, 300) || undefined,
    summary,
    kind: (ITEM_KINDS as readonly string[]).includes(kind) ? (kind as ItemKind) : 'other',
    tags: dedupeTags(list(raw.tags, 8, 40)).slice(0, 6),
    keywords: [...new Set(list(raw.keywords, 25, 60))],
    keyPoints: list(raw.keyPoints ?? raw.key_points, 6, 200),
    language: str(raw.language).slice(0, 10) || undefined,
  };
}
