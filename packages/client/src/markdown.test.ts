import { describe, expect, it } from 'vitest';
import { parseMarkdown, plainText, safeHref, type Block } from './markdown';

const types = (blocks: Block[]) => blocks.map((block) => block.type);
const only = (text: string) => parseMarkdown(text)[0]!;
const inlineOf = (text: string) => (only(text) as Extract<Block, { type: 'paragraph' }>).children;

describe('parseMarkdown', () => {
  it('reads an answer with every kind of block', () => {
    const blocks = parseMarkdown(
      ['## 结论', '', '先看这篇 [#12]，**重点**是 `useEffect`。', '', '1. 第一步', '2. 第二步', '   - 细节', '', '```ts', 'const a = 1;', '', '  indented()', '```', '', '| 方案 | 速度 |', '| --- | ---: |', '| A | 快 |', '| B | 慢 |', '', '> 引用', '', '---', '完'].join('\n'),
    );
    expect(types(blocks)).toEqual(['heading', 'paragraph', 'list', 'code', 'table', 'quote', 'rule', 'paragraph']);
    expect(blocks[1]).toEqual({
      type: 'paragraph',
      children: [{ type: 'text', text: '先看这篇 ' }, { type: 'citation', id: 12 }, { type: 'text', text: '，' }, { type: 'strong', children: [{ type: 'text', text: '重点' }] }, { type: 'text', text: '是 ' }, { type: 'code', text: 'useEffect' }, { type: 'text', text: '。' }],
    });
    const list = blocks[2] as Extract<Block, { type: 'list' }>;
    expect(list).toMatchObject({ ordered: true, start: 1 });
    expect(list.items).toHaveLength(2);
    expect(types(list.items[1]!)).toEqual(['paragraph', 'list']);
    expect(blocks[3]).toEqual({ type: 'code', lang: 'ts', text: 'const a = 1;\n\n  indented()' });
    expect(blocks[4]).toMatchObject({ align: [null, 'right'], rows: [[[{ text: 'A' }], [{ text: '快' }]], [[{ text: 'B' }], [{ text: '慢' }]]] });
  });

  it('shows an answer that is still being written', () => {
    expect(parseMarkdown('看代码：\n```js\nlet x')).toEqual([{ type: 'paragraph', children: [{ type: 'text', text: '看代码：' }] }, { type: 'code', lang: 'js', text: 'let x' }]);
    expect(inlineOf('**还没写完')).toEqual([{ type: 'text', text: '**还没写完' }]);
    expect(inlineOf('见 [#1')).toEqual([{ type: 'text', text: '见 [#1' }]);
  });

  it('keeps list items together across blank lines and wrapped lines', () => {
    const blocks = parseMarkdown('- 一\n\n- 二\n接着二\n\n- 三\n\n后面的话');
    expect(types(blocks)).toEqual(['list', 'paragraph']);
    expect((blocks[0] as Extract<Block, { type: 'list' }>).items.map((item) => plainText(item))).toEqual(['一', '二\n接着二', '三']);
  });

  it('does not mistake numbers and symbols in a sentence for structure', () => {
    expect(types(parseMarkdown('3.14 是圆周率'))).toEqual(['paragraph']);
    expect(types(parseMarkdown('价格涨到\n2026. 年底再说'))).toEqual(['paragraph']);
    expect(inlineOf('用 snake_case_name 和 2 * 3 * 4')).toEqual([{ type: 'text', text: '用 snake_case_name 和 2 * 3 * 4' }]);
    expect(types(parseMarkdown('a | b'))).toEqual(['paragraph']);
  });

  it('never lets anything but web and mail links through', () => {
    expect(inlineOf('[点我](javascript:alert(1))').some((node) => node.type === 'link')).toBe(false);
    expect(safeHref('data:text/html,x')).toBeNull();
    expect(safeHref('/relative')).toBeNull();
    expect(inlineOf('<script>alert(1)</script>')).toEqual([{ type: 'text', text: '<script>alert(1)</script>' }]);
    expect(inlineOf('[文档](https://example.com/a_(b))')[0]).toMatchObject({ type: 'link', href: 'https://example.com/a_(b)' });
    expect(inlineOf('看 https://example.com/x?a=1。还有')).toEqual([{ type: 'text', text: '看 ' }, { type: 'link', href: 'https://example.com/x?a=1', children: [{ type: 'text', text: 'https://example.com/x?a=1' }] }, { type: 'text', text: '。还有' }]);
  });

  it('takes the text of saved pages as it is, apart from its structure', () => {
    const blocks = parseMarkdown('## 用法\n\n调用 __init__ 和 *args\n\n```\n  keep\n```\n\n- 一项', { inline: 'plain' });
    expect(types(blocks)).toEqual(['heading', 'paragraph', 'code', 'list']);
    expect(blocks[1]).toEqual({ type: 'paragraph', children: [{ type: 'text', text: '调用 __init__ 和 *args' }] });
  });

  it('gives back the text without formatting', () => {
    expect(plainText(parseMarkdown('# 标题\n\n**粗** 和 `code` [#3]\n\n- a\n- b'))).toBe('标题\n\n粗 和 code\n\n- a\n- b');
  });

  it('copes with long and hostile input', () => {
    const start = performance.now();
    parseMarkdown('**'.repeat(5000) + '\n' + '[' .repeat(5000) + '\n' + '> '.repeat(3000) + 'x\n' + '- '.repeat(500));
    parseMarkdown(`${'一段很长的话。'.repeat(20)}\n\n`.repeat(3000));
    expect(performance.now() - start).toBeLessThan(2500);
  });
});
