/**
 * Word segmentation for full-text search. Uses the ICU word segmenter that ships
 * with Node (Intl.Segmenter), which handles Chinese/Japanese dictionaries, so the
 * FTS5 index can store space separated words.
 */
const segmenter = new Intl.Segmenter('zh', { granularity: 'word' });

const STOPWORDS = new Set(
  [
    // Chinese function words and retrieval filler
    '的 了 是 在 和 与 及 或 也 都 就 而 但 把 被 让 给 对 从 向 到 于 之 其 这 那 这个 那个 这些 那些 这篇 那篇 篇',
    '一个 一些 一下 我 你 他 她 它 我们 你们 他们 我想 想 要 想要 有 有没有 没有 不 很 吗 呢 吧 啊 呀 哦',
    '哪 哪个 哪些 哪篇 什么 怎么 怎样 如何 为什么 关于 讲 讲的 说 说的 看 看过 看的 找 找到 找一下 帮 帮我 请',
    '上周 这周 本周 昨天 今天 前天 最近 之前 以前 刚才 刚刚 那天 时候 记得 好像 印象 收藏 收纳 保存 存',
    // English
    'a an the and or of to in on for with about from by at is are was were be been being this that these those',
    'it its as i me my you your we our they them what which who whom how why when where find show tell',
    'please can could would should some any all there here do does did have has had not no yes just',
  ]
    .join(' ')
    .split(/\s+/)
    .filter(Boolean),
);

const HAN = /\p{Script=Han}/u;

/** Words glued together from function words only ("过的", "看看", "是不是") say nothing either. */
const FUNCTION_CHARS = new Set([...'的了是也都就而但把被让给对从向到于之其这那不很吗呢吧啊呀哦想要有看说讲找过做个去来能会可还再又才用得地着么次我你他她它']);
const isFiller = (word: string): boolean => STOPWORDS.has(word) || (word.length > 1 && word.length <= 3 && [...word].every((char) => FUNCTION_CHARS.has(char)));

export function segmentWords(text: string): string[] {
  const words: string[] = [];
  for (const part of segmenter.segment(text)) {
    if (part.isWordLike) words.push(part.segment.toLowerCase());
  }
  return words;
}

/** Space separated words, ready for an FTS5 `unicode61` column. */
export function segmentForIndex(text: string | null | undefined): string {
  if (!text) return '';
  return segmentWords(text).join(' ');
}

/** Distinct, meaningful terms of a search query (stopwords and single latin letters removed). */
export function queryTerms(text: string, max = 16): string[] {
  const seen = new Set<string>();
  const terms: string[] = [];
  for (const word of segmentWords(text)) {
    if (isFiller(word) || seen.has(word)) continue;
    if (word.length === 1 && !HAN.test(word) && !/\d/.test(word)) continue;
    seen.add(word);
    terms.push(word);
    if (terms.length >= max) break;
  }
  return terms;
}

export function isStopword(word: string): boolean {
  return isFiller(word.toLowerCase());
}
