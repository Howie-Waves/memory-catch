const CITATION = /\[#(\d+)\]/g;

/** Ids cited as [#12], in order of first appearance. */
export function citedIds(text: string): number[] {
  return [...new Set([...text.matchAll(CITATION)].map((match) => Number(match[1])))];
}

/** Removes citations of pages the model was never shown: it can only have made them up. */
export function dropUnknownCitations(text: string, known: Set<number>): string {
  return text.replace(/[ \t]*\[#(\d+)\]/g, (mark, id: string) => (known.has(Number(id)) ? mark : ''));
}
