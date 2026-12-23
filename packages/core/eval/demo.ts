/**
 * Fills the demo folder with a believable library, for trying out the interface without real data.
 * Usage: pnpm seed:demo   (then: pnpm start:demo)
 */
import { resolve } from 'node:path';
import { createCore } from '../src/core';
import { ManualClock } from '../src/util/clock';
import { errorMessage } from '../src/util/errors';
import { createLogger } from '../src/util/logger';
import { DEMO_FOLDER, makeRoom } from './demo-folder';
import { loadEvalLibrary } from './evaluate';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

const home = resolve(process.env.MEMORY_CATCH_HOME ?? DEMO_FOLDER);
try {
  const earlier = makeRoom(home, Date.now());
  if (earlier) console.log(`原来的演示数据还在，改名为 ${earlier}`);
} catch (error) {
  console.error(errorMessage(error));
  process.exit(1);
}

/** What a model would have written about a page. The demo has no real model, so it is prepared here. */
interface About {
  kind: string;
  summary: string;
  tags: string[];
  keyPoints?: string[];
}

/** Pages read during the last days: `ago` in hours. Texts are light Markdown, as the extension sends them. */
const RECENT: { url: string; title: string; ago: number; text: string; saved?: About; site?: string }[] = [
  {
    url: 'https://blog.example.dev/react-rendering',
    title: 'React 什么时候会重新渲染？一篇讲透',
    ago: 1.2,
    site: 'Example 前端笔记',
    saved: {
      kind: 'article',
      summary: '用三个小实验说明 React 只会因为状态变化、父组件渲染和 Context 变化而重新渲染，并给出先测量、再优化的步骤。',
      tags: ['React', '前端', '性能优化'],
      keyPoints: ['props 变化本身不会触发渲染，触发渲染的是父组件', 'memo 只在比较结果相同的时候才省事', '把状态放低、把内容往上提，往往不需要 memo'],
    },
    text: [
      '很多人以为「props 变了，组件就会重新渲染」。这句话方向反了：是父组件先重新渲染，子组件才跟着拿到新的 props。',
      '## 触发渲染的只有三件事',
      '1. 组件自己的状态变了\n2. 父组件重新渲染了\n3. 它读取的 Context 的值变了',
      '除此之外的一切，比如改一个普通变量，都不会让界面更新。',
      '## 做个实验',
      '在组件里打一行日志，然后点按钮：',
      '```tsx\nfunction Parent() {\n  const [count, setCount] = useState(0);\n  console.log("Parent 渲染");\n  return (\n    <>\n      <button onClick={() => setCount(count + 1)}>{count}</button>\n      <Child />\n    </>\n  );\n}\n```',
      '每点一次，`Child` 都会跟着打印日志，即使它一个 props 都没有。',
      '> 渲染不等于更新 DOM。React 会先比较前后两次的结果，没有变化的部分不会碰页面。',
      '## 怎么减少不必要的渲染',
      '| 做法 | 适合的场景 | 代价 |\n| --- | --- | --- |\n| 把状态放低 | 只有一小块界面用到它 | 几乎没有 |\n| 把内容当 children 传进去 | 外层经常变、里层很重 | 要调整结构 |\n| memo | 子组件很贵、props 很稳定 | 每次都要比较 |',
      '先用开发者工具里的 Profiler 找到真正慢的地方，再决定用哪一种。没有测量就到处加 memo，代码会变难读，速度却不一定变快。',
      '## 小结',
      '- 渲染由状态、父组件和 Context 触发\n- 先测量，后优化\n- 调整结构通常比加缓存更有效',
    ].join('\n\n'),
  },
  { url: 'https://react.example.dev/reference/memo', title: 'memo – React', ago: 1.6, text: 'memo lets you skip re-rendering a component when its props are unchanged.\n\n## Usage\n\nWrap a component in memo to get a memoized version of it. The memoized version will usually not be re-rendered when its parent component is re-rendered as long as its props have not changed.' },
  { url: 'https://stackoverflow.com/questions/react-context-rerender', title: 'Why does every consumer re-render when a context value changes? - Stack Overflow', ago: 2.1, text: 'Every component that reads a context re-renders when the provider gets a new value. If the value is an object created during rendering, it is new every time. Memoize the value, or split the context into smaller ones.' },
  {
    url: 'https://arxiv.org/abs/2501.00663',
    title: 'Titans: Learning to Memorize at Test Time',
    ago: 4.5,
    saved: { kind: 'paper', summary: '提出一种在推理时还能继续学习的长期记忆模块，和注意力配合处理很长的上下文。', tags: ['长上下文', '记忆机制'], keyPoints: ['注意力当短期记忆，新模块当长期记忆', '用「意外程度」决定记住什么'] },
    text: 'Attention works like a short-term memory with a limited window. We present a neural long-term memory module that learns to memorize historical context at test time, and show how to combine it with attention. The surprise of an input decides how strongly it is remembered.\n\n## Architecture\n\nThree variants combine the two memories: as context, as a gate, and as a layer.',
  },
  { url: 'https://news.example.com/2026/12/llm-prices', title: '大模型 API 又降价了，便宜的长上下文意味着什么', ago: 5.2, text: '多家厂商在本周下调了长上下文模型的价格。文章认为价格下降会让「把整个资料库塞进上下文」变得可行，但检索仍然更快、更便宜，也更容易给出出处。' },
  { url: 'https://www.bilibili.com/video/BV1mealprep', title: '一周便当备餐：两小时搞定五天午饭', ago: 9, text: '视频演示了周日下午两小时的备餐流程：先腌肉，再同时蒸米饭和烤蔬菜，最后分装冷藏。周三以后的部分建议冷冻。' },
  { url: 'https://immi.example.gov.au/graduate-visa', title: 'Temporary Graduate visa: eligibility', ago: 26, saved: { kind: 'reference', summary: '毕业生临时签证的申请条件：学历、英语成绩、年龄和申请时间限制。', tags: ['签证', '毕业'] }, text: 'You can apply after completing an eligible qualification in the last six months.\n\n## What you need\n\n- a recent qualification\n- evidence of English language ability\n- adequate health insurance' },
  { url: 'https://careers.example.com/junior-frontend', title: '初级前端工程师 · 远程', ago: 27, text: '我们在找一位初级前端工程师。要求熟悉 React 和 TypeScript，能写清楚的文档，愿意和设计师一起打磨交互细节。工作地点远程，每季度线下聚一次。' },
  { url: 'https://blog.example.dev/resume-for-new-grads', title: '应届生简历怎么写：把项目讲清楚', ago: 28, saved: { kind: 'article', summary: '用「背景、做了什么、结果」三句话讲清每个项目，并把数字放在最前面。', tags: ['求职', '简历'] }, text: '招聘的人平均只看二十秒。每个项目用三句话说清楚：为什么做、你做了什么、结果怎样。能用数字的地方用数字，比如「首屏时间从三秒降到一秒」。' },
  { url: 'https://github.com/example/interview-notes', title: 'example/interview-notes: 前端面试常见问题整理', ago: 29, text: '这个仓库整理了前端面试里反复出现的问题，按照 JavaScript、浏览器、React 和网络分类，每题给出一段能直接说出口的回答。' },
  { url: 'https://design.example.org/highlighter-ui', title: '荧光笔：一种强调信息的界面风格', ago: 50, text: '用接近纸张的底色和单一的荧光黄来强调重点，可以减少界面里的颜色数量。文章给出了浅色和深色两套对比度都合格的配色。' },
  { url: 'https://www.sqlite.org/fts5.html', title: 'SQLite FTS5 Extension', ago: 52, text: 'FTS5 is an SQLite virtual table module that provides full-text search functionality to database applications. It allows the user to efficiently search a large collection of documents for a subset that contains one or more search terms.' },
];

/** The same for pages that were remembered by themselves, and for some from the evaluation library. */
const ABOUT: Record<string, About> = {
  'https://react.example.dev/reference/memo': { kind: 'docs', summary: 'memo 让组件在 props 没变时跳过重新渲染；先确认真的慢，再用它。', tags: ['React', '性能优化'] },
  'https://stackoverflow.com/questions/react-context-rerender': { kind: 'discussion', summary: '每次渲染都新建的对象会让读取 Context 的组件全部重新渲染：把值固定住，或拆成几个小的 Context。', tags: ['React', '性能优化'] },
  'https://react.dev/learn/you-might-not-need-an-effect': { kind: 'docs', summary: '很多 Effect 是多余的：渲染时能算出来的，就不需要 Effect。', tags: ['React', '前端'] },
  'https://news.example.com/2026/12/llm-prices': { kind: 'article', summary: '长上下文模型集体降价，但先检索再回答仍然更快、更便宜，也更容易给出出处。', tags: ['长上下文', '大模型'] },
  'https://arxiv.org/abs/2309.06180': { kind: 'paper', summary: '借用操作系统分页的办法管理 KV cache，几乎不浪费显存，吞吐量提高二到四倍。', tags: ['大模型推理', 'KV cache'] },
  'https://blog.example.dev/flash-attention': { kind: 'article', summary: 'FlashAttention 少读写显存而结果不变，稀疏注意力用近似换速度，两者可以一起用。', tags: ['稀疏注意力', '大模型推理'] },
  'https://course.example.rs/advance/async': { kind: 'docs', summary: 'async 函数只返回一个 Future，不 await 就不会执行；等待时线程可以去做别的事。', tags: ['Rust', '异步编程'] },
  'https://tokio.rs/tokio/tutorial/spawning': { kind: 'docs', summary: '用 tokio::spawn 开一个任务，以及为什么任务里不能借用外面的数据。', tags: ['Rust', '异步编程'] },
  'https://github.com/tokio-rs/mini-redis': { kind: 'repo', summary: '用 Tokio 写的小型 Redis，适合学习连接处理、分帧和优雅退出。', tags: ['Rust', '异步编程'] },
  'https://guide.example.edu.cn/thesis-writing': { kind: 'reference', summary: '从开题到答辩：先写方法和实验，再写引言；答辩前准备好三分钟版本。', tags: ['论文答辩', '毕业'] },
  'https://www.bilibili.com/video/BV1defense': { kind: 'video', summary: '答辩幻灯片的结构：背景一页，方法两页，结果只放最关键的一张图。', tags: ['论文答辩', '毕业'] },
  'https://www.bilibili.com/video/BV1noise': { kind: 'video', summary: '六款降噪耳机在地铁、飞机和办公室的实测：低频最强的一款，在人声环境里反而不占优势。', tags: ['降噪耳机', '选购'] },
  'https://sspai.example.com/anc-guide': { kind: 'article', summary: '主动降噪的原理，以及为什么标称的降噪深度不能代表实际体验。', tags: ['降噪耳机', '选购'] },
  'https://www.bilibili.com/video/BV1mealprep': { kind: 'video', summary: '两小时备好五天午饭：先腌肉，再同时蒸饭和烤菜，周三以后的份冷冻。', tags: ['做饭', '备餐'] },
  'https://food.example.com/butter-cookies': { kind: 'reference', summary: '一百七十度烤十五分钟，边缘上色就出炉；挤花以后要先冷藏。', tags: ['做饭', '烘焙'] },
  'https://food.example.com/basque-cheesecake': { kind: 'reference', summary: '高温快烤，表面深色、中心还会晃动时取出，冷藏一夜再切。', tags: ['做饭', '烘焙'] },
  'https://careers.example.com/junior-frontend': { kind: 'reference', summary: '远程的初级前端岗位：熟悉 React 和 TypeScript，能写清楚的文档。', tags: ['求职', '前端'] },
  'https://github.com/example/interview-notes': { kind: 'repo', summary: '按主题整理的前端面试题，每题有一段能直接说出口的回答。', tags: ['求职', '前端'] },
  'https://design.example.org/highlighter-ui': { kind: 'article', summary: '用纸张底色加一种荧光黄强调重点，附浅色和深色两套配色。', tags: ['界面设计', '配色'] },
  'https://www.sqlite.org/fts5.html': { kind: 'docs', summary: 'SQLite 自带的全文检索：建一张虚拟表，就能按关键词快速查找大量文档。', tags: ['SQLite', '全文检索'] },
};

const SITES: [string, string, string[]][] = [
  ['zhihu.com', 'https://www.zhihu.com/question/', ['为什么很多人觉得写测试浪费时间？', '墨尔本 CBD 附近租房有什么建议？', '第一次参加学术会议要准备什么？', '有哪些相见恨晚的效率工具？']],
  ['github.com', 'https://github.com/trending/', ['Trending repositories on GitHub today', 'honojs/hono: Web framework built on Web Standards', 'WiseLibs/better-sqlite3: The fastest SQLite3 library']],
  ['bilibili.com', 'https://www.bilibili.com/video/BV', ['【纪录片】深海的声音', '三分钟看懂反向传播', '露营装备开箱：一个人的周末']],
  ['stackoverflow.com', 'https://stackoverflow.com/questions/', ['How to center a div both ways? - Stack Overflow', 'TypeError: fetch failed in Node 22 - Stack Overflow']],
  ['music.example.com', 'https://music.example.com/song/', ['成都 - 歌词 - 在线音乐', '夜空中最亮的星 - 在线音乐']],
  ['taobao.example.com', 'https://taobao.example.com/item/', ['机械键盘 87 键 茶轴', '人体工学椅 护腰']],
  ['maps.example.com', 'https://maps.example.com/place/', ['State Library Victoria', 'Queen Victoria Market']],
];

const now = Date.now();
const clock = new ManualClock(now);
const core = createCore({ dataDir: home, clock, fakeLlm: true, logger: createLogger('warn'), env: { embedder: process.env.MEMORY_CATCH_EMBEDDER === 'local' ? 'local' : 'fake' } });

function describe(id: number, { kind, summary, tags, keyPoints = [] }: About): void {
  core.repos.items.update(id, { kind, summary, key_points: JSON.stringify(keyPoints), enrich_state: 'done' });
  core.repos.items.setAiTags(id, tags);
  core.repos.items.syncFts(id);
}

clock.set(now - 1.5 * DAY);
await loadEvalLibrary(core, clock);

const byAge = [...RECENT].sort((a, b) => b.ago - a.ago);
for (const page of byAge) {
  clock.set(now - page.ago * HOUR);
  const res = core.capture.capture({
    clientSessionKey: page.saved ? `demo-window-${Math.floor(page.ago / 12)}` : `auto-${new Date(clock.now()).toDateString()}`,
    source: page.saved ? 'window' : 'auto',
    tabs: [{ url: page.url, title: page.title, tabMeta: { closed: true }, content: { kind: 'html', format: 'markdown', text: page.text, siteName: page.site } }],
  });
  const id = res.results[0]!.itemId!;
  if (page.saved) describe(id, page.saved);
  await core.embeddings.indexItem(id);
}
for (const [url, about] of Object.entries(ABOUT)) {
  const id = core.repos.db.prepare('SELECT id FROM items WHERE url = ?').pluck().get(url) as number | undefined;
  if (!id) throw new Error(`No such page in the demo library: ${url}`);
  describe(id, about);
  await core.embeddings.indexCard(id);
}

clock.set(now);
core.history.sync({
  entries: SITES.flatMap(([, base, titles], s) =>
    titles.map((title, i) => ({ url: `${base}${s}${i}`, title, lastVisitAt: now - ((s * 7 + i * 3) % 40) * 9 * HOUR - (s + 1) * 13 * 60_000, visitCount: 1 + ((s + i) % 4) })),
  ),
});
core.capture.capture({ clientSessionKey: 'demo-note', source: 'tab', tabs: [{ url: 'https://design.example.org/highlighter-ui', title: '荧光笔：一种强调信息的界面风格', note: '新版界面的灵感来源', content: { kind: 'unavailable', reason: 'discarded' } }] });

await core.topics.refresh();
for (const message of ['上周看的那篇讲 KV cache 的文章', '总结一下我收藏的关于 Rust 异步的资料']) {
  clock.set(now - 3 * HOUR);
  await core.chat.send({ message }, () => undefined);
}
// what is still queued would replace the prepared texts with those of the demo's stand-in model
core.repos.db.exec('DELETE FROM jobs');
await core.close();
console.log(`演示数据已写入 ${home}`);
