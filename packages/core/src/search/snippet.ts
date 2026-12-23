export interface Snippet {
  snippet: string;
  highlights: [number, number][];
}

/** Heading, quote and code marks are useful in the reader, but noise in a one-line preview. */
function plain(text: string): string {
  return text
    .replace(/^```.*$/gm, ' ')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^>\s?/gm, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const WORD = /[\p{Script=Latin}\p{N}]/u;

/** Every place where one of the words occurs (latin words only at the start of a word: "ai" is not in "maintain"). */
export function findTerms(text: string, terms: string[]): [number, number][] {
  const lower = text.toLowerCase();
  const needles = [...new Set(terms.map((t) => t.toLowerCase().trim()).filter(Boolean))].sort((a, b) => b.length - a.length);
  const taken = new Uint8Array(text.length);
  const ranges: [number, number][] = [];
  for (const needle of needles) {
    const latin = WORD.test(needle[0]!);
    for (let at = lower.indexOf(needle); at >= 0; at = lower.indexOf(needle, at + needle.length)) {
      if (latin && at > 0 && WORD.test(lower[at - 1]!)) continue;
      const end = at + needle.length;
      let free = true;
      for (let i = at; i < end; i++) if (taken[i]) free = false;
      if (!free) continue;
      taken.fill(1, at, end);
      ranges.push([at, end]);
    }
  }
  return ranges.sort((a, b) => a[0] - b[0]);
}

/**
 * Cuts the part of the text where most of the query's words are close together, and returns the
 * character ranges of every match inside it.
 */
export function makeSnippet(text: string, terms: string[], maxLength = 180): Snippet {
  const clean = plain(text);
  const matches = findTerms(clean, terms);
  let start = 0;
  if (matches.length) {
    let best = -1;
    for (let i = 0; i < matches.length; i++) {
      const from = matches[i]![0];
      const words = new Set<string>();
      for (let j = i; j < matches.length && matches[j]![1] <= from + maxLength * 0.65; j++) {
        words.add(clean.slice(matches[j]![0], matches[j]![1]).toLowerCase());
      }
      if (words.size > best) {
        best = words.size;
        start = Math.max(0, from - Math.floor(maxLength / 3));
      }
    }
  }
  // begin at a word or sentence rather than in the middle of one
  if (start > 0) {
    const boundary = clean.slice(start, start + 24).search(/[\s，。；：、！？]/);
    if (boundary >= 0) start += boundary + 1;
  }
  const end = Math.min(clean.length, start + maxLength);
  const prefix = start > 0 ? '…' : '';
  const suffix = end < clean.length ? '…' : '';
  return {
    snippet: `${prefix}${clean.slice(start, end)}${suffix}`,
    highlights: matches.filter(([a, b]) => a >= start && b <= end).map(([a, b]) => [a - start + prefix.length, b - start + prefix.length]),
  };
}
