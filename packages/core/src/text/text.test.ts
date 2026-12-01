import { describe, expect, it } from 'vitest';
import { queryTerms, segmentForIndex, segmentWords } from './segment';
import { chunkText, estimateTokens } from './chunk';
import { normalizeWhitespace, wordCount } from '../util/text';

describe('segmentation', () => {
  it('splits Chinese into words and lowercases latin words', () => {
    expect(segmentWords('稀疏注意力机制 Transformer')).toEqual(['稀疏', '注意力', '机制', 'transformer']);
  });

  it('builds a space separated index string', () => {
    expect(segmentForIndex('检索增强生成RAG')).toBe('检索 增强 生成 rag');
    expect(segmentForIndex(null)).toBe('');
  });

  it('extracts query terms without stopwords or duplicates', () => {
    const terms = queryTerms('我想找上周看的那篇讲稀疏注意力机制的论文，注意力');
    expect(terms).toContain('稀疏');
    expect(terms).toContain('注意力');
    expect(terms).toContain('论文');
    expect(terms).not.toContain('的');
    expect(terms).not.toContain('我想');
    expect(terms.filter((t) => t === '注意力')).toHaveLength(1);
  });

  it('drops English stopwords', () => {
    expect(queryTerms('find the paper about the KV cache')).toEqual(['paper', 'kv', 'cache']);
  });
});

describe('estimateTokens', () => {
  it('counts CJK characters individually and latin text per ~4 chars', () => {
    expect(estimateTokens('注意力')).toBe(3);
    expect(estimateTokens('abcdefgh')).toBe(2);
  });
});

describe('chunkText', () => {
  it('returns nothing for empty text', () => {
    expect(chunkText('   \n\n ')).toEqual([]);
  });

  it('keeps short text as a single chunk', () => {
    expect(chunkText('Hello world.\n\nSecond paragraph.')).toEqual(['Hello world.\nSecond paragraph.']);
  });

  it('respects the target size and overlaps neighbouring chunks', () => {
    const paragraphs = Array.from({ length: 40 }, (_, i) => `Paragraph ${i} ` + 'lorem ipsum dolor sit amet '.repeat(8));
    const chunks = chunkText(paragraphs.join('\n\n'), { targetTokens: 200, overlapTokens: 60 });
    expect(chunks.length).toBeGreaterThan(3);
    for (const c of chunks) expect(estimateTokens(c)).toBeLessThanOrEqual(260);
    // the last paragraph of a chunk reappears at the start of the next one
    const firstLast = chunks[0]!.split('\n').at(-1)!;
    expect(chunks[1]!.startsWith(firstLast)).toBe(true);
    // every paragraph is covered
    const joined = chunks.join('\n');
    for (let i = 0; i < 40; i++) expect(joined).toContain(`Paragraph ${i} `);
  });

  it('splits a long Chinese paragraph by sentence', () => {
    const sentence = '这是一个关于稀疏注意力机制的很长的句子，用来测试分块。';
    const chunks = chunkText(sentence.repeat(60), { targetTokens: 120, overlapTokens: 20 });
    expect(chunks.length).toBeGreaterThan(5);
    for (const c of chunks) expect(estimateTokens(c)).toBeLessThanOrEqual(150);
  });

  it('hard-splits a giant sentence without punctuation', () => {
    const chunks = chunkText('字'.repeat(1000), { targetTokens: 100, overlapTokens: 0 });
    expect(chunks.length).toBe(10);
    expect(chunks.join('')).toBe('字'.repeat(1000));
  });

  it('caps the number of chunks', () => {
    const text = Array.from({ length: 100 }, (_, i) => `段落${i}` + '内容'.repeat(100)).join('\n\n');
    expect(chunkText(text, { targetTokens: 100, maxChunks: 5 })).toHaveLength(5);
  });
});

describe('text utils', () => {
  it('normalizes whitespace', () => {
    expect(normalizeWhitespace('a\r\n\r\n\r\n\r\nb \t c  \n')).toBe('a\n\nb c');
  });

  it('counts words for mixed text', () => {
    expect(wordCount('Hello world 你好世界')).toBe(6);
  });
});
