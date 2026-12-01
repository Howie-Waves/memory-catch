import { describe, expect, it } from 'vitest';
import { cleanTitle, isPlaceholderTitle } from './heuristics';

describe('cleanTitle', () => {
  it.each([
    ['GitHub - tokio-rs/tokio: A runtime for writing reliable asynchronous applications', undefined, 'tokio-rs/tokio: A runtime for writing reliable asynchronous applications'],
    ['[2502.11089] Native Sparse Attention: Hardware-Aligned and Natively Trainable Sparse Attention', undefined, 'Native Sparse Attention: Hardware-Aligned and Natively Trainable Sparse Attention'],
    ['Paper page - Native Sparse Attention', undefined, 'Native Sparse Attention'],
    ['Transformer (deep learning) - Wikipedia', undefined, 'Transformer (deep learning)'],
    ['Coroutines and tasks — Python 3.15.2 documentation', 'Python documentation', 'Coroutines and tasks'],
    ['使用 Fetch - Web API | MDN', 'MDN Web Docs', '使用 Fetch - Web API'],
    ['在 Webhook 端点中接收 Stripe 事件 | Stripe 文档', 'Stripe', '在 Webhook 端点中接收 Stripe 事件'],
    ['React Hooks 入门教程 - 阮一峰的网络日志', undefined, 'React Hooks 入门教程'],
    ['Rust 异步编程详解-CSDN博客', undefined, 'Rust 异步编程详解'],
    ['Understanding async Rust | Example Blog', 'Example Blog', 'Understanding async Rust'],
  ])('%s', (title, site, expected) => {
    expect(cleanTitle(title, site)).toBe(expected);
  });

  it('keeps titles whose last part is real content', () => {
    expect(cleanTitle('GPT-4 Technical Report - OpenAI Research', undefined)).toBe('GPT-4 Technical Report - OpenAI Research');
    expect(cleanTitle('Foo - Git', 'GitHub')).toBe('Foo - Git');
    expect(cleanTitle('异步编程基础 - Rust 程序设计语言 简体中文版', undefined)).toBe('异步编程基础 - Rust 程序设计语言 简体中文版');
    expect(cleanTitle('Hacker News', undefined)).toBe('Hacker News');
    expect(cleanTitle('Docs - Wikipedia', undefined)).toBe('Docs');
  });
});

describe('isPlaceholderTitle', () => {
  it('recognises stand-in titles', () => {
    const url = 'https://huggingface.co/papers/2502.11089';
    for (const title of ['', url, 'huggingface.co', 'huggingface.co/papers/2502.11089', '2502.11089', 'paper.pdf']) {
      expect(isPlaceholderTitle(title, url)).toBe(true);
    }
    expect(isPlaceholderTitle('www.example.com', 'https://www.example.com/')).toBe(true);
    expect(isPlaceholderTitle('Native Sparse Attention', url)).toBe(false);
  });
});

describe('titleFromUrl', () => {
  it('reads like a title when the URL allows, and stays a placeholder', async () => {
    const { titleFromUrl } = await import('./heuristics');
    const wiki = 'https://en.wikipedia.org/wiki/Transformer_(deep_learning_architecture)';
    expect(titleFromUrl(wiki)).toBe('Transformer (deep learning architecture)');
    expect(titleFromUrl('https://huggingface.co/papers/2502.11089')).toBe('huggingface.co/papers/2502.11089');
    expect(titleFromUrl('https://news.ycombinator.com/')).toBe('news.ycombinator.com');
    expect(titleFromUrl('https://zh.wikipedia.org/wiki/%E6%B3%A8%E6%84%8F%E5%8A%9B%E6%9C%BA%E5%88%B6')).toBe('注意力机制');
    expect(isPlaceholderTitle(titleFromUrl(wiki), wiki)).toBe(true);
  });
});
