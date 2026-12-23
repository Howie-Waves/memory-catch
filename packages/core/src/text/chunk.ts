import type { TextFormat } from '@memory-catch/contract';
import { isCjkChar } from '../util/text';
import { normalizeText, textBlocks } from './structure';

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
  /** Default: plain paragraphs. */
  format?: TextFormat;
}

interface Unit {
  text: string;
  heading: boolean;
}

/** A longer heading is a sentence, not worth repeating. */
const MAX_REPEATED_HEADING_TOKENS = 30;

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

/** Cuts code at line ends into pieces of ~targetTokens. */
function splitLines(code: string, targetTokens: number): string[] {
  const pieces: string[] = [];
  let current: string[] = [];
  let tokens = 0;
  for (const line of code.split('\n')) {
    const cost = estimateTokens(line) + 1;
    if (current.length && tokens + cost > targetTokens) {
      pieces.push(current.join('\n'));
      current = [];
      tokens = 0;
    }
    current.push(line);
    tokens += cost;
  }
  if (current.length) pieces.push(current.join('\n'));
  return pieces.flatMap((piece) => (estimateTokens(piece) <= targetTokens ? [piece] : hardSplit(piece, targetTokens)));
}

/**
 * Splits text into retrieval chunks of ~targetTokens, preferring section, then paragraph, then
 * sentence boundaries, with trailing units of each chunk repeated (overlap) at the start of the
 * next one. A section that needs several chunks has its heading at the top of each.
 */
export function chunkText(text: string, opts: ChunkOptions = {}): string[] {
  const target = opts.targetTokens ?? 350;
  const overlap = opts.overlapTokens ?? 50;
  const maxChunks = opts.maxChunks ?? 400;
  const format = opts.format ?? 'plain';

  const units: Unit[] = [];
  const add = (texts: string[], heading = false) => units.push(...texts.map((unit) => ({ text: unit, heading })));
  for (const block of textBlocks(normalizeText(text, format), format)) {
    if (estimateTokens(block.text) <= target) add([block.text], block.type === 'heading');
    else if (block.type === 'code') add(splitLines(block.text, target));
    else for (const sentence of splitSentences(block.text)) add(estimateTokens(sentence) <= target ? [sentence] : hardSplit(sentence, target));
  }

  const chunks: string[] = [];
  let current: Unit[] = [];
  let currentTokens = 0;
  let hasNew = false;
  let section: Unit | null = null;

  const flush = (overlapping = true) => {
    if (!hasNew) return;
    // a heading at the very end belongs to what follows
    const last = current.at(-1)!;
    const carried = last.heading && current.length > 1 ? current.pop()! : null;
    chunks.push(current.map((unit) => unit.text).join('\n'));
    hasNew = false;
    const keep: Unit[] = carried ? [carried] : [];
    let kept = carried ? estimateTokens(carried.text) : 0;
    if (overlapping && !carried) {
      for (let i = current.length - 1; i >= 0 && !current[i]!.heading; i--) {
        const unitTokens = estimateTokens(current[i]!.text);
        if (kept + unitTokens > overlap) break;
        keep.unshift(current[i]!);
        kept += unitTokens;
      }
      if (section && estimateTokens(section.text) <= MAX_REPEATED_HEADING_TOKENS) {
        keep.unshift(section);
        kept += estimateTokens(section.text);
      }
    }
    current = keep;
    currentTokens = kept;
  };

  for (const unit of units) {
    if (chunks.length >= maxChunks) break;
    const unitTokens = estimateTokens(unit.text);
    if (unit.heading) {
      // a new section starts a new chunk, unless the one before would be tiny
      if (hasNew && !current.at(-1)!.heading && currentTokens >= target / 2) flush(false);
      section = unit;
    }
    if (hasNew && currentTokens + unitTokens > target) {
      flush();
      if (chunks.length >= maxChunks) break;
    }
    // drop overlap that would push a single big unit past the target
    while (current.length && currentTokens + unitTokens > target) {
      currentTokens -= estimateTokens(current.shift()!.text);
    }
    current.push(unit);
    currentTokens += unitTokens;
    hasNew = true;
  }
  if (chunks.length < maxChunks) flush();
  return chunks;
}
