import { describe, expect, it } from 'vitest';
import { glossaryMatches, glossarySize } from './glossary';

const found = (text: string) => glossaryMatches(text).map((match) => text.slice(match.start, match.end));

describe('the glossary', () => {
  it('links the Chinese and the English way to say a term', () => {
    const [match] = glossaryMatches('一篇讲稀疏注意力的论文');
    expect(match!.forms).toEqual(['稀疏注意力', 'sparse attention']);
    expect(glossaryMatches('Sparse Attention')[0]!.forms).toContain('稀疏注意力');
  });

  it('takes the longest term and never overlaps', () => {
    expect(found('自注意力和稀疏注意力')).toEqual(['自注意力', '稀疏注意力']);
    expect(found('向量数据库')).toEqual(['向量数据库']);
  });

  it('matches whole English words, hyphens and plurals', () => {
    expect(found('A chain-of-thought prompt')).toEqual(['chain-of-thought']);
    expect(found('coffees and recipes')).toEqual(['coffees', 'recipes']);
    expect(found('storage')).toEqual([]); // not "rag"
    expect(found('chain, of thought')).toEqual([]);
  });

  it('finds an English term glued to Chinese', () => {
    expect(found('RAG检索增强生成')).toEqual(['RAG', '检索增强生成']);
  });

  it('does not search the other way round for ambiguous words', () => {
    expect(glossaryMatches('进程调度')[0]!.forms).toContain('process');
    expect(found('the process of writing')).toEqual([]);
  });

  it('is a lookup, not a scan: thousands of titles take a moment', () => {
    expect(glossarySize).toBeGreaterThan(500);
    const start = performance.now();
    for (let i = 0; i < 5000; i++) glossaryMatches(`第 ${i} 篇：Rust 异步编程入门 Future async await 与 Tokio 运行时`);
    expect(performance.now() - start).toBeLessThan(1500);
  });
});
