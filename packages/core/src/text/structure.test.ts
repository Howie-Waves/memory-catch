import { describe, expect, it } from 'vitest';
import { chunkText, estimateTokens } from './chunk';
import { normalizeText, plainText, textBlocks, wordsKey } from './structure';

const PAGE = ['# 标题', '', '开头 一段。', '', '## 安装', '', '1. 先装  依赖', '   - 细节', '2. 再启动', '', '```bash', 'npm   install', '', '  npm start', '```', '', '> 一句引用', '', '| 名字 | 说明 |', '| --- | --- |', '| a\\|b | 或 |'].join('\n');

describe('structured text', () => {
  it('is tidied without losing indentation or touching code', () => {
    expect(normalizeText(PAGE, 'markdown')).toBe(PAGE.replace('先装  依赖', '先装 依赖'));
    expect(normalizeText('a\r\n\r\n\r\n\r\nb \t c  \n', 'markdown')).toBe('a\n\nb c');
    expect(normalizeText('```\n\n\nx\n```', 'markdown')).toBe('```\n\n\nx\n```');
  });

  it('gives search the words without the markers', () => {
    expect(textBlocks(PAGE, 'markdown')).toEqual([
      { type: 'heading', text: '标题' },
      { type: 'text', text: '开头 一段。' },
      { type: 'heading', text: '安装' },
      { type: 'text', text: '- 先装  依赖\n- 细节\n- 再启动' },
      { type: 'code', text: 'npm   install\n\n  npm start' },
      { type: 'text', text: '一句引用' },
      { type: 'text', text: '名字  说明\na|b  或' },
    ]);
    expect(plainText('# 注释\n正文', 'plain')).toBe('# 注释\n正文');
  });

  it('knows the same words in another shape', () => {
    const flat = '标题\n\n开头 一段。\n\n安装\n\n- 先装 依赖\n- 细节\n- 再启动\n\nnpm install\n\n  npm start\n\n一句引用\n\n名字 说明\n\na|b 或';
    expect(wordsKey(PAGE)).toBe(wordsKey(flat));
    expect(wordsKey(PAGE)).not.toBe(wordsKey(`${flat} 又加了一句`));
  });

  it('is cut into passages along its sections, each with its heading', () => {
    const section = (name: string, n: number) => `## ${name}\n\n${Array.from({ length: n }, (_, i) => `${name}的第 ${i} 段，${'讲了一些内容'.repeat(6)}。`).join('\n\n')}`;
    const chunks = chunkText([section('安装', 3), section('配置', 8), section('常见问题', 2)].join('\n\n'), { targetTokens: 150, overlapTokens: 30, format: 'markdown' });
    expect(chunks[0]).toMatch(/^安装\n安装的第 0 段/);
    for (const chunk of chunks) expect(estimateTokens(chunk)).toBeLessThanOrEqual(200);
    const config = chunks.filter((chunk) => chunk.includes('配置的第'));
    expect(config.length).toBeGreaterThan(1);
    for (const chunk of config.slice(1)) expect(chunk.startsWith('配置\n')).toBe(true);
    // no passage ends with a heading that has nothing under it
    for (const chunk of chunks) expect(['安装', '配置', '常见问题']).not.toContain(chunk.split('\n').at(-1));
  });
});
