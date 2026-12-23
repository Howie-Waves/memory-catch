import type { ItemKind, QueryInterpretation } from '@memory-catch/contract';

/**
 * Reads filters out of the way people ask: "上周看的那篇讲稀疏注意力的论文" →
 * last week, papers, "稀疏注意力". Plain rules, no model: instant, free and predictable.
 * Times are in the time zone of this machine, which is the user's.
 */
export interface Interpreted {
  /** What is left to search for. */
  text: string;
  from?: number;
  to?: number;
  kinds: ItemKind[];
  domains: string[];
  tags: string[];
  /** Quoted phrases: pages must contain them. */
  phrases: string[];
  parts: QueryInterpretation['parts'];
}

const DAY = 24 * 60 * 60 * 1000;

// ---- time -----------------------------------------------------------------------------------

type Range = [from: number, to: number];
interface TimeRule {
  pattern: RegExp;
  range(match: RegExpExecArray, now: Date): Range | null;
}

const startOfDay = (now: Date, offset = 0) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset).getTime();
const endOfDay = (now: Date, offset = 0) => startOfDay(now, offset + 1) - 1;
const days = (now: Date, from: number, to: number): Range => [startOfDay(now, from), endOfDay(now, to)];
const month = (year: number, index: number): Range => [new Date(year, index, 1).getTime(), new Date(year, index + 1, 1).getTime() - 1];
const year = (y: number): Range => [new Date(y, 0, 1).getTime(), new Date(y + 1, 0, 1).getTime() - 1];
/** Monday = 0 … Sunday = 6. */
const weekday = (now: Date) => (now.getDay() + 6) % 7;
const week = (now: Date, offset: number): Range => days(now, offset * 7 - weekday(now), offset * 7 - weekday(now) + 6);

const ZH_DIGITS: Record<string, number> = { 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
function number(text: string): number {
  if (/^\d+$/.test(text)) return Number(text);
  const words: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
  const word = words[text.toLowerCase()];
  if (word) return word;
  const ten = text.indexOf('十');
  if (ten < 0) return ZH_DIGITS[text] ?? NaN;
  return (ten === 0 ? 1 : (ZH_DIGITS[text.slice(0, ten)] ?? NaN)) * 10 + (ten === text.length - 1 ? 0 : (ZH_DIGITS[text.slice(ten + 1)] ?? NaN));
}
const ZH_NUM = '\\d{1,3}|[一二两三四五六七八九十]{1,3}';
const EN_NUM = '\\d{1,3}|an?|one|two|three|four|five|six|seven|eight|nine|ten';
const ZH_WEEKDAYS = '一二三四五六日天';
const EN_WEEKDAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
const EN_MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
/** What makes "周三", "3月" or "周末" a time of reading rather than a subject. */
const READING = '(?=\\s*(?:我|看|读|存|收|浏览|打开|刷|那|的时候|早|上午|中午|下午|晚))';
const PART_OF_DAY = '(?:早上|上午|中午|下午|晚上|晚|夜里)?';

/** "three weeks ago" is a memory, not a date: the range is wider the longer ago it is. */
function ago(now: Date, count: number, unit: string): Range | null {
  if (!Number.isFinite(count)) return null;
  if (/天|日|day/.test(unit)) return days(now, -count - 1, Math.min(0, -count + 1));
  if (/周|星期|礼拜|week/.test(unit)) return days(now, -count * 7 - 4, Math.min(0, -count * 7 + 4));
  if (/月|month/.test(unit)) return days(now, -Math.round(count * 30.4) - 15, Math.min(0, -Math.round(count * 30.4) + 15));
  if (/年|year/.test(unit)) return days(now, -count * 365 - 120, Math.min(0, -count * 365 + 120));
  return null;
}
function within(now: Date, count: number, unit: string): Range | null {
  if (!Number.isFinite(count)) return null;
  const size = /天|日|day/.test(unit) ? 1 : /周|星期|礼拜|week/.test(unit) ? 7 : /月|month/.test(unit) ? 30 : 365;
  return days(now, -count * size + (size === 1 ? 1 : 0), 0);
}
/** The most recent past occurrence of a month (or day of a month). */
function pastMonth(now: Date, index: number, day?: number): Range | null {
  if (index < 0 || index > 11 || (day !== undefined && (day < 1 || day > 31))) return null;
  const from = (y: number) => new Date(y, index, day ?? 1);
  const y = from(now.getFullYear()).getTime() > now.getTime() ? now.getFullYear() - 1 : now.getFullYear();
  return day === undefined ? month(y, index) : [from(y).getTime(), from(y).getTime() + DAY - 1];
}

const TIME_RULES: TimeRule[] = [
  { pattern: /(\d{4})[-/年](\d{1,2})[-/月](\d{1,2})[日号]?(?!\s*(?:发表|发布|出版))/, range: (m) => { const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])); return Number.isNaN(d.getTime()) ? null : [d.getTime(), d.getTime() + DAY - 1]; } },
  { pattern: new RegExp(`(\\d{4})年(\\d{1,2})月份?${READING}`), range: (m) => month(Number(m[1]), Number(m[2]) - 1) },
  { pattern: /大前天/, range: (_, now) => days(now, -3, -3) },
  { pattern: new RegExp(`前天${PART_OF_DAY}`), range: (_, now) => days(now, -2, -2) },
  { pattern: new RegExp(`昨[天日晚]${PART_OF_DAY}`), range: (_, now) => days(now, -1, -1) },
  { pattern: new RegExp(`今[天日早晚](?!头条)${PART_OF_DAY}`), range: (_, now) => days(now, 0, 0) },
  { pattern: /刚才|刚刚/, range: (_, now) => [Math.min(startOfDay(now), now.getTime() - 12 * 3_600_000), endOfDay(now)] },
  { pattern: /上上个?(?:周|星期|礼拜)/, range: (_, now) => week(now, -2) },
  { pattern: /上个?周末/, range: (_, now) => { const [from] = week(now, -1); return [from + 5 * DAY, from + 7 * DAY - 1]; } },
  { pattern: new RegExp(`(上|这|本)个?(?:周|星期|礼拜)([${ZH_WEEKDAYS}])${PART_OF_DAY}`), range: (m, now) => {
      const index = Math.min(6, ZH_WEEKDAYS.indexOf(m[2]!));
      const offset = (m[1] === '上' ? -7 : 0) - weekday(now) + index;
      return days(now, offset, offset);
    } },
  { pattern: /(上|这|本)一?个?(?:周|星期|礼拜)/, range: (m, now) => week(now, m[1] === '上' ? -1 : 0) },
  { pattern: new RegExp(`周末${READING}`), range: (_, now) => { const back = weekday(now) >= 5 ? 0 : -1; const [from] = week(now, back); return [from + 5 * DAY, from + 7 * DAY - 1]; } },
  { pattern: new RegExp(`(?:周|星期|礼拜)([${ZH_WEEKDAYS}])${READING}${PART_OF_DAY}`), range: (m, now) => {
      const index = Math.min(6, ZH_WEEKDAYS.indexOf(m[1]!));
      const back = (weekday(now) - index + 7) % 7;
      return days(now, -back, -back);
    } },
  { pattern: /半年(?:多)?(?:以|之)?前/, range: (_, now) => days(now, -260, -100) },
  { pattern: /半个月(?:多)?(?:以|之)?前/, range: (_, now) => days(now, -25, -8) },
  { pattern: new RegExp(`(?:${ZH_NUM}|半|几)\\s?个?多?(?:小时|钟头|分钟)(?:以|之)?前`), range: (_, now) => [Math.min(startOfDay(now), now.getTime() - 12 * 3_600_000), endOfDay(now)] },
  { pattern: new RegExp(`(${ZH_NUM})\\s?个?多?(天|日|周|星期|礼拜|月|年)(?:以|之)?前`), range: (m, now) => ago(now, number(m[1]!), m[2]!) },
  { pattern: /[好几]几?天(?:以|之)?前/, range: (_, now) => days(now, -14, -1) },
  { pattern: /[好几]几?个?(?:周|星期|礼拜)(?:以|之)?前/, range: (_, now) => days(now, -60, -8) },
  { pattern: /[好几]几?个?月(?:以|之)?前/, range: (_, now) => days(now, -365, -40) },
  { pattern: new RegExp(`(?:最近|过去|近)这?\\s?(${ZH_NUM})\\s?个?(天|日|周|星期|礼拜|月|年)(?:以?内|以来|里)?`), range: (m, now) => within(now, number(m[1]!), m[2]!) },
  { pattern: /(?:前|这|最近这?|近)几天/, range: (_, now) => days(now, -8, 0) },
  { pattern: /(?:前|这|最近这?|近)几个?(?:周|星期)/, range: (_, now) => days(now, -45, 0) },
  { pattern: /(?:前|这|最近这?|近)几个月/, range: (_, now) => days(now, -150, 0) },
  { pattern: /上上个?月/, range: (_, now) => month(now.getFullYear(), now.getMonth() - 2) },
  { pattern: /上个?月/, range: (_, now) => month(now.getFullYear(), now.getMonth() - 1) },
  { pattern: /(?:这个|本)月/, range: (_, now) => month(now.getFullYear(), now.getMonth()) },
  { pattern: /(今|去|前)年(?:的?(\d{1,2}|[一二三四五六七八九十]{1,2})月份?)?/, range: (m, now) => {
      const y = now.getFullYear() - { 今: 0, 去: 1, 前: 2 }[m[1] as '今' | '去' | '前'];
      return m[2] ? month(y, number(m[2]) - 1) : year(y);
    } },
  { pattern: new RegExp(`(\\d{1,2}|[一二三四五六七八九十]{1,2})\\s?月\\s?(\\d{1,2}|[一二三四五六七八九十]{1,3})[日号](?!\\s*(?:发表|发布|出版))`), range: (m, now) => pastMonth(now, number(m[1]!) - 1, number(m[2]!)) },
  { pattern: new RegExp(`(\\d{1,2}|[一二三四五六七八九十]{1,2})\\s?月份?${READING}`), range: (m, now) => pastMonth(now, number(m[1]!) - 1) },
  { pattern: /最近(?!邻|点|公共|祖先|距离)|近期|近来|这阵子|这段时间/, range: (_, now) => days(now, -30, 0) },
  // English
  { pattern: /\bthe day before yesterday\b/i, range: (_, now) => days(now, -2, -2) },
  { pattern: /\byesterday\b/i, range: (_, now) => days(now, -1, -1) },
  { pattern: /\b(?:today|this (?:morning|afternoon|evening)|tonight)\b/i, range: (_, now) => days(now, 0, 0) },
  { pattern: /\blast weekend\b/i, range: (_, now) => { const [from] = week(now, -1); return [from + 5 * DAY, from + 7 * DAY - 1]; } },
  { pattern: /\b(this|last|past) (week|month|year)\b/i, range: (m, now) => {
      const back = /this/i.test(m[1]!) ? 0 : 1;
      if (/week/i.test(m[2]!)) return week(now, -back);
      return /month/i.test(m[2]!) ? month(now.getFullYear(), now.getMonth() - back) : year(now.getFullYear() - back);
    } },
  { pattern: new RegExp(`\\b(${EN_NUM}) (day|week|month|year)s? ago\\b`, 'i'), range: (m, now) => ago(now, number(m[1]!), m[2]!.toLowerCase()) },
  { pattern: /\b(?:a few|some|a couple of|couple of) (day|week|month)s? ago\b/i, range: (m, now) => (/day/i.test(m[1]!) ? days(now, -14, -1) : /week/i.test(m[1]!) ? days(now, -60, -8) : days(now, -365, -40)) },
  { pattern: new RegExp(`\\b(?:in the |over the )?(?:last|past) (${EN_NUM}) (day|week|month|year)s?\\b`, 'i'), range: (m, now) => within(now, number(m[1]!), m[2]!.toLowerCase()) },
  { pattern: /\b(?:in the |over the )?(?:last|past) few (day|week|month)s\b/i, range: (m, now) => (/day/i.test(m[1]!) ? days(now, -8, 0) : /week/i.test(m[1]!) ? days(now, -45, 0) : days(now, -150, 0)) },
  { pattern: new RegExp(`\\b(?:last|on) (${EN_WEEKDAYS.join('|')})\\b`, 'i'), range: (m, now) => {
      const back = (weekday(now) - EN_WEEKDAYS.indexOf(m[1]!.toLowerCase()) + 7) % 7 || 7;
      return days(now, -back, -back);
    } },
  { pattern: new RegExp(`\\b(?:in|last) (${EN_MONTHS.join('|')})\\b`, 'i'), range: (m, now) => pastMonth(now, EN_MONTHS.indexOf(m[1]!.toLowerCase())) },
  { pattern: /\b(?:recently|lately)\b/i, range: (_, now) => days(now, -30, 0) },
];

// ---- sites ----------------------------------------------------------------------------------

/** `alone`: the name on its own is hardly ever the subject of a page, so it always means "on that site". */
const SITES: { names: string; domains: string[]; alone?: boolean }[] = [
  { names: '知乎|zhihu', domains: ['zhihu.com'], alone: true },
  { names: 'b\\s?站|哔哩哔哩|bilibili', domains: ['bilibili.com', 'b23.tv'], alone: true },
  { names: '小红书', domains: ['xiaohongshu.com', 'xhslink.com'], alone: true },
  { names: '微信公众号|公众号', domains: ['mp.weixin.qq.com'], alone: true },
  { names: '微博', domains: ['weibo.com', 'weibo.cn'], alone: true },
  { names: '豆瓣', domains: ['douban.com'], alone: true },
  { names: 'csdn', domains: ['csdn.net'], alone: true },
  { names: '掘金', domains: ['juejin.cn'], alone: true },
  { names: '少数派', domains: ['sspai.com'], alone: true },
  { names: '油管|youtube', domains: ['youtube.com', 'youtu.be'] },
  { names: 'v2ex', domains: ['v2ex.com'], alone: true },
  { names: '语雀', domains: ['yuque.com'] },
  { names: '飞书', domains: ['feishu.cn', 'larksuite.com'] },
  { names: '36\\s?氪', domains: ['36kr.com'], alone: true },
  { names: '百度百科', domains: ['baike.baidu.com'], alone: true },
  { names: '维基百科|维基|wikipedia', domains: ['wikipedia.org'] },
  { names: '淘宝', domains: ['taobao.com', 'tmall.com'] },
  { names: '京东', domains: ['jd.com'] },
  { names: 'github', domains: ['github.com'] },
  { names: 'gitlab', domains: ['gitlab.com'] },
  { names: 'gitee|码云', domains: ['gitee.com'] },
  { names: 'stack\\s?overflow', domains: ['stackoverflow.com', 'stackexchange.com'] },
  { names: 'hacker\\s?news', domains: ['news.ycombinator.com'] },
  { names: 'reddit', domains: ['reddit.com'] },
  { names: 'twitter|推特', domains: ['x.com', 'twitter.com'] },
  { names: 'medium', domains: ['medium.com'] },
  { names: 'arxiv', domains: ['arxiv.org'] },
  { names: 'hugging\\s?face', domains: ['huggingface.co'] },
  { names: 'mdn', domains: ['developer.mozilla.org'] },
  { names: 'notion', domains: ['notion.so', 'notion.site'] },
  { names: 'linkedin|领英', domains: ['linkedin.com'] },
  { names: 'npm', domains: ['npmjs.com'] },
  { names: 'pypi', domains: ['pypi.org'] },
];
const SITE_NOUN = '视频|文章|回答|问题|帖子|仓库|项目|论文|笔记|专栏|讨论|页面|链接|那';
const SITE_RULES = SITES.map((site) => ({
  ...site,
  pattern: new RegExp(
    [
      `(?:在|从|去)?\\s*(?<![\\p{L}\\p{N}])(?:${site.names})\\s*(?:上面|里面|上|里)(?:的(?!${SITE_NOUN}))?`,
      `(?:在|从)\\s*(?:${site.names})(?![\\p{Script=Latin}\\p{N}])`,
      `(?<![\\p{L}\\p{N}])(?:${site.names})\\s*的?\\s*(?=${SITE_NOUN})`,
      `\\b(?:on|from)\\s+(?:${site.names})\\b`,
      ...(site.alone ? [`(?<![^\\s,，])(?:${site.names})(?![^\\s,，])`] : []),
    ].join('|'),
    'iu',
  ),
}));

// ---- kinds ----------------------------------------------------------------------------------

const KIND_NOUNS: { zh: string; en: string; kinds: ItemKind[]; label: string }[] = [
  { zh: '论文|文献', en: 'papers?', kinds: ['paper'], label: '论文' },
  { zh: '视频|录像', en: 'videos?', kinds: ['video'], label: '视频' },
  { zh: '代码仓库|仓库|代码库|开源项目|项目', en: 'repos?|repositor(?:y|ies)', kinds: ['repo'], label: '代码仓库' },
  { zh: '官方文档|文档', en: 'docs|documentation', kinds: ['docs', 'reference'], label: '文档' },
  { zh: '帖子|讨论|问答|回答', en: 'threads?|discussions?', kinds: ['discussion'], label: '讨论' },
  { zh: '新闻|报道', en: 'news', kinds: ['news'], label: '新闻' },
  { zh: '文章|博客|博文|推文', en: 'articles?|blog\\s?posts?|posts?', kinds: ['article', 'news'], label: '文章' },
];
/** The noun names the type only where a type can stand: "讲 KV cache 的论文", not "论文写作指南". */
const KIND_RULES = KIND_NOUNS.map((noun) => ({
  ...noun,
  pattern: new RegExp(
    [
      `(?:的|那篇|那个|那条|这篇|一篇|一个|几篇|(?<=^|[\\s，,]))\\s*(?:${noun.zh})(?=\\s*$|[\\s，,。.？?！!]|在哪|呢|吗|来着|有哪些|叫什么)`,
      // "机器学习文章": the type is glued to the subject at the end
      `(?<=\\p{Script=Han}{2})(?<!毕业|学位|硕士|博士|写|发表?)(?:${noun.zh.replace('|项目', '').replace('|问答|回答', '')})(?=\\s*$)`,
      `(?:^\\s*|\\b(?:the|a|an|that|those|any|some|which|what)\\s+)(?:${noun.en})(?=\\s+(?:on|about|that|which|from|i|for|of|with)\\b|\\s*[?.!]?\\s*$)`,
      `\\s(?:${noun.en})(?=\\s*[?.!]?\\s*$)`,
    ].join('|'),
    'iu',
  ),
}));

// ---- fillers --------------------------------------------------------------------------------

/** Whole phrases only: "找工作", "请求头", "查询优化" and "过拟合" start with the same characters and must survive. */
const ZH_LEADING = new RegExp(
  `^(?:${[
    '我(?=之前|以前|曾|当时|好像|似乎|记得|想|要|看|读|存|收|打开|浏览|刷|在|有)',
    '(?:之前|以前|曾经|当时|好像|似乎|记得|印象中|印象里)(?:在)?',
    '(?:想|要|想要)(?:找|看|搜|查)(?:一下|找|下)?(?![询索阅])',
    '(?:请|麻烦)?帮(?:我|忙)(?:找|搜|查)?(?:一下|找|下|到)?',
    '(?:找|查|搜)(?:一下|一找|找|下|到)',
    '有没有|有(?=一篇|一个|篇|个)',
    '看(?:过|到|了)?(?:过|了)?的|看过|看到|看了|读过的?|读到的?|读了|读的|存过的?|存的|听(?:过|到)?的',
    '(?:收藏|收纳|保存|浏览|打开|刷到|存下来?)(?:过|了)?的?(?=那|一|的|\\s|讲|关于|$)的?',
    '[那这哪](?:一)?(?:篇|个|条|些|种|本|部)|一(?:篇|个|条|些|本|部)|几(?:篇|个|条)|(?:篇|个)(?=讲|关于)',
    '关于|有关(?!系)|讲(?:的是|的|述|解)?(?![座义稿师台堂课坛话究述])|说的是|说的|是(?=讲|说|关于)|的|[，,、]',
  ].join('|')})+`,
  'u',
);
const ZH_TRAILING =
  /(?:(?:的|相关的?|有关的?|方面的?|\s)(?:内容|资料|网页|页面|网站|链接|东西|介绍)|相关的?|有关的?|的|来着|在哪里|在哪儿|在哪|是什么|叫什么|是哪篇|是哪个|有哪些|呢|吗|吧|[？?。！!，,])+$/u;
/** What is left of "上周三看的论文" once the time and the type are gone. */
const ZH_ONLY_FILLER = /^(?:看|读|存|收|刷|找|的|了|过|内容|资料|网页|页面|网站|链接|东西|记录)+$/u;
const EN_VERB = '(?:read|reading|see|saw|seen|save|saved|visit|visited|watch|watched|open|opened|look(?:ed|ing)? at|bookmark(?:ed)?)';
const EN_LEADING = new RegExp(
  `^(?:(?:what|which|where)\\s+(?:did|have|had|was|were)\\s+(?:i|we)\\b(?:\\s+${EN_VERB}\\b)?|(?:please\\s+)?(?:show|find|get|give)\\s+me|(?:search(?:ing)?|look(?:ing)?)\\s+for|do\\s+i\\s+have|(?:something|anything|everything|pages?|stuff|things?)\\s+(?:about|on)|(?:i|we)\\s+${EN_VERB}|about|on|regarding|the|that|those|an?|some|any)\\b\\s*`,
  'i',
);
const EN_TRAILING = new RegExp(`\\s+(?:(?:that|which)\\s+)?(?:i|we)\\s+(?:have\\s+|had\\s+|was\\s+|were\\s+)?${EN_VERB}(?:\\s+(?:about|on|before))?\\s*[?.!]*$`, 'i');

function stripFillers(text: string): string {
  // spaces matter in "讲 KV cache 的": work on the whole text, then on the pieces between Chinese and Latin
  let current = text.replace(/\s+/g, ' ').trim();
  for (let round = 0; round < 6; round++) {
    const before = current;
    current = current.replace(ZH_LEADING, '').trim();
    current = current.replace(ZH_TRAILING, '').trim();
    if (!/\p{Script=Han}/u.test(current)) {
      current = ` ${current}`.replace(EN_TRAILING, '').trim();
      // "on" or "that" alone may be all there is while typing
      if (/\s/.test(current)) current = current.replace(EN_LEADING, '').trim();
    }
    if (current === before) break;
  }
  return ZH_ONLY_FILLER.test(current) ? '' : current;
}

// ---- putting it together ----------------------------------------------------------------------

export function interpretQuery(query: string, nowMs: number): Interpreted {
  const now = new Date(nowMs);
  const result: Interpreted = { text: '', kinds: [], domains: [], tags: [], phrases: [], parts: [] };
  let text = ` ${query.normalize('NFKC').replace(/\s+/g, ' ')} `;
  const take = (pattern: RegExp): RegExpExecArray | null => {
    const match = pattern.exec(text);
    if (match) text = `${text.slice(0, match.index)} ${text.slice(match.index + match[0].length)}`;
    return match;
  };

  for (let match = take(/["“]([^"“”]{2,80})["”]/u); match; match = take(/["“]([^"“”]{2,80})["”]/u)) result.phrases.push(match[1]!.trim());
  for (let match = take(/(?<=\s)site:([\w.-]+\.[a-z]{2,})(?=\s)/i); match; match = take(/(?<=\s)site:([\w.-]+\.[a-z]{2,})(?=\s)/i)) {
    result.domains.push(match[1]!.toLowerCase());
    result.parts.push({ type: 'site', label: match[1]!.toLowerCase(), match: match[0] });
  }
  for (let match = take(/(?<=\s)#([^\s#]{1,40})(?=\s)/u); match; match = take(/(?<=\s)#([^\s#]{1,40})(?=\s)/u)) {
    result.tags.push(match[1]!);
    result.parts.push({ type: 'tag', label: match[1]!, match: match[0] });
  }

  for (const rule of TIME_RULES) {
    const match = rule.pattern.exec(text);
    if (!match) continue;
    const range = rule.range(match, now);
    if (!range) continue;
    take(rule.pattern);
    [result.from, result.to] = range;
    result.parts.push({ type: 'time', label: match[0].trim(), match: match[0].trim() });
    break; // one time per question
  }
  for (const rule of SITE_RULES) {
    const match = take(rule.pattern);
    if (!match) continue;
    result.domains.push(...rule.domains);
    result.parts.push({ type: 'site', label: rule.domains[0]!, match: match[0].trim() });
    break;
  }
  for (const rule of KIND_RULES) {
    const match = take(rule.pattern);
    if (!match) continue;
    result.kinds.push(...rule.kinds);
    result.parts.push({ type: 'kind', label: rule.label, match: match[0].trim() });
    break;
  }

  // a question that only asks for a time, site or type keeps nothing to search for; anything else keeps its words
  const stripped = stripFillers(text);
  const onlyFilters = result.parts.length > 0 && !stripped;
  result.text = onlyFilters ? '' : stripped || text.trim() || result.phrases.join(' ');
  if (result.phrases.length && result.text !== result.phrases.join(' ')) result.text = [...result.phrases, stripped].filter(Boolean).join(' ');
  return result;
}
