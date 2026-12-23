import type { TextFormat } from '@memory-catch/contract';
import { normalizeWhitespace } from '../util/text';

/**
 * The text of web pages is kept as light Markdown (headings, lists, quotes, tables, code), PDFs and pages saved
 * by earlier versions as plain paragraphs. Search looks at words, so it gets the text without the markers.
 */

const FENCE = /^\s*(`{3,}|~{3,})/;
/** Markers at the start of a line: quote, heading, bullet, number — possibly several ("> - "). */
const LINE_MARKERS = /^\s*(?:(?:>\s?|#{1,6}\s+|[-*+]\s+|\d{1,9}[.)]\s+)\s*)+/;

export interface TextBlock {
  type: 'heading' | 'code' | 'text';
  /** Without Markdown markers. */
  text: string;
}

const closes = (line: string, fence: string): boolean => {
  const run = FENCE.exec(line)?.[1];
  return run !== undefined && run[0] === fence[0] && run.length >= fence.length && line.trim() === run;
};

/** Tidies a text without touching what its format needs: indentation of lists, and code letter by letter. */
export function normalizeText(text: string, format: TextFormat): string {
  if (format === 'plain') return normalizeWhitespace(text);
  const out: string[] = [];
  let fence: string | null = null;
  for (const raw of text.replace(/\r\n?/g, '\n').split('\n')) {
    if (fence !== null) {
      out.push(raw.trimEnd());
      if (closes(raw, fence)) fence = null;
      continue;
    }
    fence = FENCE.exec(raw)?.[1] ?? null;
    const line = raw.replace(/[\t\f\v\u00a0]/g, ' ').trimEnd();
    const content = line.trimStart();
    if (content) out.push(' '.repeat(Math.min(line.length - content.length, 24)) + content.replace(/ {2,}/g, ' '));
    else if (out.length && out.at(-1) !== '') out.push('');
  }
  return out.join('\n').trimEnd();
}

/** The parts of a text in reading order, markers removed. */
export function textBlocks(text: string, format: TextFormat): TextBlock[] {
  if (format === 'plain') {
    return text
      .split(/\n{2,}/)
      .map((part) => part.trim())
      .filter(Boolean)
      .map((part) => ({ type: 'text', text: part }));
  }
  const blocks: TextBlock[] = [];
  let paragraph: string[] = [];
  const flush = () => {
    if (paragraph.length) blocks.push({ type: 'text', text: paragraph.join('\n') });
    paragraph = [];
  };
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const fence = FENCE.exec(line)?.[1];
    if (fence !== undefined) {
      flush();
      const code: string[] = [];
      for (i++; i < lines.length && !closes(lines[i]!, fence); i++) code.push(lines[i]!);
      if (code.join('').trim()) blocks.push({ type: 'code', text: code.join('\n').trimEnd() });
      continue;
    }
    if (!line.trim()) {
      flush();
      continue;
    }
    if (/^#{1,6}\s/.test(line)) {
      flush();
      blocks.push({ type: 'heading', text: line.replace(/^#{1,6}\s+/, '').trim() });
      continue;
    }
    if (/^\s*\|.*\|\s*$/.test(line)) {
      // the ruler under a table's header says nothing
      if (!/^[\s|:-]+$/.test(line)) paragraph.push(line.trim().slice(1, -1).replace(/\\\|/g, '|').split(' | ').map((cell) => cell.trim()).filter(Boolean).join('  '));
      continue;
    }
    const words = line.replace(LINE_MARKERS, '').trim();
    // list items stay recognisable in a passage
    if (words) paragraph.push(/^\s*(?:>\s?)*(?:[-*+]|\d{1,9}[.)])\s/.test(line) ? `- ${words}` : words);
  }
  flush();
  return blocks;
}

/** The text without Markdown markers. */
export const plainText = (text: string, format: TextFormat): string =>
  format === 'plain'
    ? text
    : textBlocks(text, format)
        .map((block) => block.text)
        .join('\n\n');

/** Equal for two copies of a text that only differ in their structure or white space. */
export function wordsKey(text: string): string {
  return text
    .split('\n')
    .map((line) => (FENCE.test(line) ? '' : line.replace(LINE_MARKERS, '')))
    .join('')
    .replace(/[^\p{L}\p{N}]+/gu, '')
    .toLowerCase();
}
