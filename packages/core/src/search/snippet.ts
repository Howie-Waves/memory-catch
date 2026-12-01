export interface Snippet {
  snippet: string;
  highlights: [number, number][];
}

/**
 * Cuts a window of the original text around the first query term and returns
 * the character ranges of every term occurrence inside that window.
 */
export function makeSnippet(text: string, terms: string[], maxLength = 180): Snippet {
  const clean = text.replace(/\s+/g, ' ').trim();
  const lower = clean.toLowerCase();
  const needles = [...new Set(terms.map((t) => t.toLowerCase()).filter((t) => t.length > 0))].sort(
    (a, b) => b.length - a.length,
  );
  let first = -1;
  for (const needle of needles) {
    const at = lower.indexOf(needle);
    if (at >= 0 && (first < 0 || at < first)) first = at;
  }
  const start = first < 0 ? 0 : Math.max(0, first - Math.floor(maxLength / 3));
  const end = Math.min(clean.length, start + maxLength);
  const prefix = start > 0 ? '…' : '';
  const suffix = end < clean.length ? '…' : '';
  const body = clean.slice(start, end);
  const snippet = `${prefix}${body}${suffix}`;

  const taken: boolean[] = new Array(body.length).fill(false);
  const ranges: [number, number][] = [];
  const bodyLower = body.toLowerCase();
  for (const needle of needles) {
    let from = 0;
    while (from <= bodyLower.length - needle.length) {
      const at = bodyLower.indexOf(needle, from);
      if (at < 0) break;
      const overlaps = taken.slice(at, at + needle.length).some(Boolean);
      if (!overlaps) {
        for (let i = at; i < at + needle.length; i++) taken[i] = true;
        ranges.push([at + prefix.length, at + prefix.length + needle.length]);
      }
      from = at + needle.length;
    }
  }
  ranges.sort((a, b) => a[0] - b[0]);
  return { snippet, highlights: ranges };
}
