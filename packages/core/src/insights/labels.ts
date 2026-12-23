import { glossaryMatches } from '../text/glossary';
import { isStopword, segmentWords } from '../text/segment';

/** What naming a group needs to know about one page. */
export interface LabelledPage {
  title: string;
  tags: string[];
  keywords: string[];
}

export interface GroupLabel {
  text: string;
  /** Share of the group's pages it applies to, 0..1. */
  share: number;
  score: number;
}

const WEIGHTS = { tag: 3, keyword: 1.2, title: 1 };
/** Words that say nothing about a subject. */
const EMPTY_WORDS = new Set(
  '教程 指南 介绍 入门 详解 笔记 总结 文章 博客 文档 官方 首页 页面 网站 使用 方法 问题 分析 学习 最佳 实践 一文 看懂 完全 手册 知乎 专栏 bilibili 哔哩哔哩 掘金 github guide tutorial introduction intro docs documentation blog home page part how-to overview official using use new best practices understanding learn learning getting started ultimate complete vs way tips'.split(' '),
);
const HAN = /\p{Script=Han}/u;

const keyOf = (label: string) => label.trim().toLowerCase().replace(/[\s_-]+/g, ' ');

/** The labels one page could give to its group, with their weight. */
export type PageLabels = Map<string, { text: string; weight: number }>;

/** The labels of a whole library: how many pages there are, and to how many of them each label applies. */
export interface LibraryLabels {
  pages: number;
  pagesWith: Map<string, number>;
}

/** Candidate labels of one page: its tags and keywords, and the words of its title. */
export function labelsOf(page: LabelledPage): PageLabels {
  const labels: PageLabels = new Map();
  const add = (text: string, weight: number) => {
    const key = keyOf(text);
    if (key.length < 2 || key.length > 24 || /^\d+$/.test(key) || EMPTY_WORDS.has(key) || isStopword(key)) return;
    const known = labels.get(key);
    if (!known) labels.set(key, { text: text.trim(), weight });
    else if (weight > known.weight) known.weight = weight;
  };
  for (const tag of page.tags) add(tag, WEIGHTS.tag);
  for (const keyword of page.keywords) add(keyword, WEIGHTS.keyword);
  // known terms first ("稀疏注意力"), so that the segmenter does not break them up; then the remaining words
  let rest = page.title;
  for (const match of glossaryMatches(page.title)) {
    add(page.title.slice(match.start, match.end), WEIGHTS.title * 1.3);
    rest = `${rest.slice(0, match.start)}${' '.repeat(match.end - match.start)}${rest.slice(match.end)}`;
  }
  for (const word of segmentWords(rest)) {
    if (word.length < (HAN.test(word) ? 2 : 3)) continue;
    const at = rest.toLowerCase().indexOf(word);
    add(at < 0 ? word : rest.slice(at, at + word.length), WEIGHTS.title); // as written: "Rust", not "rust"
  }
  return labels;
}

export function countLabels(library: Iterable<PageLabels>): LibraryLabels {
  const pagesWith = new Map<string, number>();
  let pages = 0;
  for (const labels of library) {
    pages++;
    for (const key of labels.keys()) pagesWith.set(key, (pagesWith.get(key) ?? 0) + 1);
  }
  return { pages, pagesWith };
}

/**
 * What a group of pages is about: labels most of its pages share and the rest of the library does not
 * ("Rust" says something about a group; "教程" does not).
 */
export function groupLabels(group: PageLabels[], library: LibraryLabels): GroupLabel[] {
  const found = new Map<string, { spellings: Map<string, number>; weight: number; pages: number }>();
  for (const page of group) {
    for (const [key, { text, weight }] of page) {
      const entry = found.get(key) ?? { spellings: new Map(), weight: 0, pages: 0 };
      entry.spellings.set(text, (entry.spellings.get(text) ?? 0) + 1);
      entry.weight += weight;
      entry.pages++;
      found.set(key, entry);
    }
  }
  return [...found]
    .filter(([, entry]) => entry.pages >= Math.min(2, group.length))
    .map(([key, entry]) => ({
      text: [...entry.spellings].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]![0],
      share: entry.pages / group.length,
      score: (entry.weight / group.length) * Math.log(1 + library.pages / (library.pagesWith.get(key) ?? 1)),
    }))
    .sort((a, b) => b.score - a.score || a.text.localeCompare(b.text));
}

/** A name of one or two labels: "Rust · 异步" when no single label covers most of the group. */
export function groupName(labels: GroupLabel[], fallback: string): string {
  const [first, ...others] = labels;
  if (!first) return fallback;
  if (first.share >= 0.75) return first.text;
  const second = others.find((label) => !overlaps(label.text, first.text) && label.score > first.score * 0.45);
  return second ? `${first.text} · ${second.text}` : first.text;
}

function overlaps(a: string, b: string): boolean {
  const [x, y] = [keyOf(a), keyOf(b)];
  return x.includes(y) || y.includes(x);
}
