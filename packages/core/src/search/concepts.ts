import { glossaryMatches } from '../text/glossary';
import { queryTerms, segmentWords } from '../text/segment';
import { buildFtsQuery } from './fts-query';

const HAN = /\p{Script=Han}/u;
/** Ideas looked at for coverage; the rest of a long question still takes part in ranking. */
const MAX_CONCEPTS = 8;

/** One idea of a query: a word, a short compound, or a known term with its translations. */
export interface Concept {
  /** FTS5 expression that matches it. */
  fts: string;
  /** Ways to write it, for highlighting. */
  words: string[];
}

/** "那首歌", "这部电影": the segmenter keeps these glued together; only the noun matters. */
const DEMONSTRATIVE = /[那这哪](?:一)?[首部本段篇个条张家款种位场句]/gu;
const PARTICLES = new Set([...'过做个去来能会可还再又才用给把被让得地着么次位中里外上下前后时']);

/**
 * The words of a text, with neighbouring single characters put back together: the segmenter's dictionary does
 * not know every word ("航班" → 航 + 班), and one character says nothing.
 */
function joinSingles(text: string): string[] {
  const meaningful = new Set(queryTerms(text, 64));
  const out: string[] = [];
  let run = '';
  const flush = () => {
    if (run) out.push(run);
    run = '';
  };
  for (const word of segmentWords(text)) {
    if (word.length === 1 && HAN.test(word) && meaningful.has(word) && !PARTICLES.has(word)) {
      run += word;
      continue;
    }
    flush();
    if (meaningful.has(word)) out.push(word);
  }
  flush();
  return [...new Set(out)];
}

const phrase = (words: string[]) => `"${words.map((w) => w.replace(/"/g, '""')).join(' ')}"`;

/**
 * The ideas in a query. A short Chinese compound stays one idea that must appear as a phrase —
 * "位置编码" is not 位置 + 编码 anywhere in a long page; a known term also counts in the other language;
 * other words count on their own.
 */
export function queryConcepts(q: string): Concept[] {
  const text = q.normalize('NFKC');
  const out: Concept[] = [];
  let rest = '';
  let at = 0;
  for (const match of glossaryMatches(text)) {
    rest += `${text.slice(at, match.start)} \u0000${out.length} `;
    at = match.end;
    const forms = match.forms.map((form) => segmentWords(form)).filter((words) => words.length);
    out.push({ fts: [...new Set(forms.map(phrase))].join(' OR '), words: match.forms });
  }
  rest += text.slice(at);

  // keep the order of the query: known terms are placeholders between the other words
  const known = out.splice(0);
  const chunks = rest
    .replace(DEMONSTRATIVE, ' ')
    .split(/[\s,，。.!！?？;；:：、()（）"“”'‘’《》「」]+/u)
    .filter(Boolean)
    .map((chunk) => ({ chunk, words: /^\u0000/.test(chunk) ? [] : joinSingles(chunk) }));
  // lone Chinese characters (过, 做, 的…) are mostly particles: they only count when the query has nothing longer
  const dropSingles = known.length > 0 || chunks.some(({ words }) => words.some((w) => !(w.length === 1 && HAN.test(w))));
  for (const { chunk, words: all } of chunks) {
    const placeholder = /^\u0000(\d+)$/.exec(chunk);
    if (placeholder) {
      out.push(known[Number(placeholder[1])]!);
      continue;
    }
    const words = all.filter((w) => !(dropSingles && w.length === 1 && HAN.test(w)));
    // a compound is short, all Chinese, and made only of its words (a clause like "它的核心思路是什么" loses fillers)
    const compound = words.length >= 2 && chunk.length <= 6 && words.join('') === chunk && words.every((w) => HAN.test(w));
    if (compound) {
      out.push({ fts: phrase(segmentWords(chunk)), words: [chunk] });
      continue;
    }
    for (const word of words) {
      const parts = segmentWords(word);
      const fts = parts.length > 1 ? phrase(parts) : buildFtsQuery([word], { prefixLast: word.length > 2 });
      if (fts) out.push({ fts, words: [word] });
    }
  }
  // nothing but filler ("看过", "how to"): then the filler is what the user is looking for
  const all = segmentWords(text);
  if (all.length && out.every(({ words }) => words.every((word) => PARTICLES.has(word)))) return [{ fts: phrase(all), words: [text.trim()] }];
  const seen = new Set<string>();
  return out.filter((concept) => !seen.has(concept.fts) && seen.add(concept.fts)).slice(0, MAX_CONCEPTS);
}

/**
 * A text in a script without spaces between words. Where the words begin and end depends on what stands around
 * them ("看过" → 看 + 过, "看过的" → 看 + 过的), so a title that contains it letter by letter must be looked up as well.
 */
export const isUnspaced = (text: string): boolean => text.trim().length >= 2 && /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u.test(text);

/** Everything worth highlighting for these ideas, longest first. */
export function conceptWords(concepts: Concept[]): string[] {
  return [...new Set(concepts.flatMap((c) => c.words.flatMap((word) => (HAN.test(word) && word.length > 4 ? [word, ...queryTerms(word)] : [word]))))]
    .filter((word) => word.trim().length > 0)
    .sort((a, b) => b.length - a.length);
}

/**
 * How much of a query each document covers, 0..1: the share of the query's ideas it contains, each weighted by
 * rarity (IDF), so "稀疏注意力" outweighs "核心". Ideas no document contains still count, as the rarest kind —
 * otherwise "红烧肉怎么做" would be "fully covered" by any page that says 做.
 */
export function coverage(concepts: Concept[], total: number, matching: (fts: string) => Set<number>): { of: (id: number) => number; ids: Set<number> } {
  const sets = concepts.map((concept) => matching(concept.fts));
  const weights = sets.map((set) => Math.log(1 + (Math.max(1, total) + 1) / (set.size + 1)));
  const sum = weights.reduce((a, b) => a + b, 0) || 1;
  return {
    of: (id) => (sets.length ? sets.reduce((acc, set, i) => acc + (set.has(id) ? weights[i]! : 0), 0) / sum : 1),
    ids: new Set(sets.flatMap((set) => [...set])),
  };
}
