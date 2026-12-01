import { isCjkChar, normalizeWhitespace } from '../util/text';

/** Rough token estimate that works for mixed Chinese/English: 1 per CJK char, 1 per ~4 other chars. */
export function estimateTokens(text: string): number {
  let cjk = 0;
  let other = 0;
  for (const ch of text) {
    if (isCjkChar(ch)) cjk++;
    else other++;
  }
  return cjk + Math.ceil(other / 4);
}

export interface ChunkOptions {
  targetTokens?: number;
  overlapTokens?: number;
  maxChunks?: number;
}

function splitSentences(paragraph: string): string[] {
  return paragraph
    .split(/(?<=[。！？!?；;])\s*|(?<=\.)\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Slices text that has no usable sentence boundary into pieces of ~targetTokens. */
function hardSplit(text: string, targetTokens: number): string[] {
  const pieces: string[] = [];
  let current = '';
  let tokens = 0;
  for (const ch of text) {
    const cost = isCjkChar(ch) ? 1 : 0.25;
    if (tokens + cost > targetTokens && current) {
      pieces.push(current);
      current = '';
      tokens = 0;
    }
    current += ch;
    tokens += cost;
  }
  if (current.trim()) pieces.push(current);
  return pieces;
}

/**
 * Splits text into retrieval chunks of ~targetTokens, preferring paragraph, then
 * sentence boundaries, with trailing units of each chunk repeated (overlap) at the
 * start of the next one.
 */
export function chunkText(text: string, opts: ChunkOptions = {}): string[] {
  const target = opts.targetTokens ?? 350;
  const overlap = opts.overlapTokens ?? 50;
  const maxChunks = opts.maxChunks ?? 400;
  const normalized = normalizeWhitespace(text);
  if (!normalized) return [];

  const units: string[] = [];
  for (const raw of normalized.split(/\n{2,}/)) {
    const paragraph = raw.trim();
    if (!paragraph) continue;
    if (estimateTokens(paragraph) <= target) {
      units.push(paragraph);
      continue;
    }
    for (const sentence of splitSentences(paragraph)) {
      if (estimateTokens(sentence) <= target) units.push(sentence);
      else units.push(...hardSplit(sentence, target));
    }
  }

  const chunks: string[] = [];
  let current: string[] = [];
  let currentTokens = 0;
  let hasNew = false;

  const flush = () => {
    if (!hasNew) return;
    chunks.push(current.join('\n'));
    hasNew = false;
    const keep: string[] = [];
    let kept = 0;
    for (let i = current.length - 1; i >= 0; i--) {
      const unitTokens = estimateTokens(current[i]!);
      if (kept + unitTokens > overlap) break;
      keep.unshift(current[i]!);
      kept += unitTokens;
    }
    current = keep;
    currentTokens = kept;
  };

  for (const unit of units) {
    if (chunks.length >= maxChunks) break;
    const unitTokens = estimateTokens(unit);
    if (hasNew && currentTokens + unitTokens > target) {
      flush();
      if (chunks.length >= maxChunks) break;
    }
    // drop overlap that would push a single big unit past the target
    while (current.length && currentTokens + unitTokens > target) {
      currentTokens -= estimateTokens(current.shift()!);
    }
    current.push(unit);
    currentTokens += unitTokens;
    hasNew = true;
  }
  if (chunks.length < maxChunks) flush();
  return chunks;
}
