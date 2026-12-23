import { describe, expect, it } from 'vitest';
import { parseHTML } from 'linkedom';
import { extractArticle, htmlToMarkdown, readMeta, resolveLang } from './index';

const doc = (html: string) => parseHTML(html).document as unknown as Document;

const paragraph = (n: number) =>
  `<p>Paragraph ${n}: Rust futures are lazy state machines that only make progress when an executor polls them. ` +
  `Tokio schedules tasks across worker threads and wakes them through wakers when IO becomes ready.</p>`;

const BLOG = `<!doctype html><html lang="en"><head>
  <title>Understanding async Rust | Example Blog</title>
  <meta property="og:site_name" content="Example Blog">
  <meta name="description" content="A tour of futures, executors and wakers.">
  <meta property="article:published_time" content="2026-11-02T08:00:00Z">
  <meta name="author" content="Ferris">
</head><body>
  <nav><a href="/">Home</a> · <a href="/about">About</a> · <a href="/tags">Tags</a></nav>
  <article>
    <h1>Understanding async Rust</h1>
    ${Array.from({ length: 6 }, (_, i) => paragraph(i + 1)).join('\n')}
    <ul><li>Futures are lazy</li><li>Executors poll</li></ul>
    <pre>async fn main() {\n    run().await;\n}</pre>
  </article>
  <footer>© 2026 Example Blog · Subscribe · Privacy</footer>
  <script>console.log('tracking')</script>
</body></html>`;

describe('extractArticle', () => {
  it('extracts the main text with paragraph structure and drops chrome', () => {
    const result = extractArticle(doc(BLOG));
    expect(result.title).toContain('Understanding async Rust');
    expect(result.text).toContain('Paragraph 1: Rust futures are lazy');
    expect(result.text).toMatch(/Paragraph 1:[\s\S]*\n\nParagraph 2:/);
    expect(result.text).toContain('- Futures are lazy');
    expect(result.text).toContain('async fn main() {\n    run().await;\n}');
    expect(result.text).not.toContain('tracking');
    expect(result.text).not.toContain('Subscribe');
    expect(result.lang).toBe('en');
    expect(result.siteName).toBe('Example Blog');
    expect(result.publishedTime).toBe('2026-11-02T08:00:00Z');
    expect(result.meta.authors).toEqual(['Ferris']);
  });

  it('falls back to body text on short pages', () => {
    const result = extractArticle(doc('<html><head><title>Tiny</title></head><body><div>Just a short note about KV cache.</div></body></html>'));
    expect(result.title).toBe('Tiny');
    expect(result.text).toBe('Just a short note about KV cache.');
  });

  it('caps the text length', () => {
    expect(extractArticle(doc(BLOG), { maxChars: 50 }).text).toHaveLength(50);
  });

  // shaped like an mdBook page: a hidden keyboard-help dialog before the chapter, and a template lang="en"
  const BOOK = `<!doctype html><html lang="en"><head><title>异步编程基础 - Rust 程序设计语言 简体中文版</title></head><body>
    <div id="help" class="hidden"><h2>Keyboard shortcuts</h2><p>Press ← or → to navigate between chapters. Press S or / to search in the book. Press ? to show this help. Press Esc to hide this help.</p></div>
    <main><h1>异步编程基础：Async、Await、Future 与 Stream</h1>
    ${Array.from({ length: 6 }, (_, i) => `<p>第 ${i + 1} 段：许多操作需要等待一段时间才能完成，例如网络请求和文件读写。异步编程让程序在等待时可以去做别的事情，Rust 用 Future 和 async/await 语法来表达这种并发。</p>`).join('\n')}
    <details><summary>延伸阅读</summary><p>执行器会在 Future 可以继续时轮询它，这部分内容默认折叠。</p></details>
    </main></body></html>`;
  const hiddenByClass = (el: Element) => el.classList.contains('hidden');

  it('leaves out what the page does not show, but keeps collapsed sections', () => {
    const result = extractArticle(doc(BOOK), { isHidden: hiddenByClass });
    expect(result.text).not.toContain('Keyboard shortcuts');
    expect(result.text).toContain('第 1 段');
    expect(result.text).toContain('执行器会在 Future 可以继续时轮询它');
  });

  it('reads pages whose <html> class sounds like page chrome (mdBook: "sidebar-visible")', () => {
    const toc = Array.from({ length: 40 }, (_, i) => `<li><a href="ch${i}.html">${i + 1}. 第 ${i + 1} 章 标题</a></li>`).join('');
    const page = `<!doctype html><html lang="zh-CN" class="sidebar-visible js light"><head><title>异步编程基础</title></head><body>
      <div id="mdbook-body-container">
        <nav id="mdbook-sidebar" class="sidebar" aria-label="Table of contents"><mdbook-sidebar-scrollbox class="sidebar-scrollbox"><ol class="chapter">${toc}</ol></mdbook-sidebar-scrollbox></nav>
        <div id="mdbook-page-wrapper" class="page-wrapper"><div class="page"><div id="mdbook-content" class="content"><main>
          <h1>异步编程基础：Async、Await、Future 与 Stream</h1>
          ${Array.from({ length: 6 }, (_, i) => `<p>第 ${i + 1} 段：许多操作需要等待一段时间才能完成，例如网络请求和文件读写。异步编程让程序在等待时可以去做别的事情，Rust 用 Future 和 async/await 语法来表达这种并发。</p>`).join('\n')}
        </main></div></div></div>
      </div></body></html>`;
    const result = extractArticle(doc(page));
    expect(result.text).toMatch(/^#+ 异步编程基础/);
    expect(result.text).not.toContain('第 40 章 标题');
  });

  it('trusts the text over a template lang attribute', () => {
    expect(extractArticle(doc(BOOK), { isHidden: hiddenByClass }).lang).toBe('zh');
    expect(extractArticle(doc(BLOG)).lang).toBe('en');
    expect(extractArticle(doc(BLOG.replace('lang="en"', ''))).lang).toBe('en');
    expect(extractArticle(doc(BLOG.replace('lang="en"', 'lang="zh-CN"'))).lang).toBe('en');
  });
});

describe('resolveLang', () => {
  it('keeps a matching declaration and fixes a wrong one', () => {
    const zh = '这是一段中文内容，讲的是注意力机制和长上下文建模，里面也会夹杂一些 English terms 比如 Transformer。'.repeat(3);
    expect(resolveLang(zh, 'zh-CN')).toBe('zh-CN');
    expect(resolveLang(zh, 'en')).toBe('zh');
    expect(resolveLang('日本語のテキストです。注意機構について説明します。'.repeat(4), 'en')).toBe('ja');
    expect(resolveLang('Ein kurzer deutscher Text über Aufmerksamkeit und lange Kontexte.'.repeat(2), 'de')).toBe('de');
    expect(resolveLang('short', 'fr')).toBe('fr');
  });
});

describe('readMeta', () => {
  it('reads scholarly citation tags', () => {
    const meta = readMeta(
      doc(`<html><head><title>x</title>
        <meta name="citation_title" content="Native Sparse Attention">
        <meta name="citation_author" content="Yuan, Jingyang">
        <meta name="citation_author" content="Gao, Huazuo">
        <meta name="citation_doi" content="10.48550/arXiv.2502.11089">
        <meta name="citation_pdf_url" content="https://arxiv.org/pdf/2502.11089">
        <meta name="citation_arxiv_id" content="2502.11089">
        <meta name="citation_date" content="2025/02/16">
        <meta name="keywords" content="sparse attention, long context; efficiency">
        <link rel="canonical" href="https://arxiv.org/abs/2502.11089">
      </head><body></body></html>`),
    );
    expect(meta).toMatchObject({
      title: 'Native Sparse Attention',
      authors: ['Yuan, Jingyang', 'Gao, Huazuo'],
      doi: '10.48550/arXiv.2502.11089',
      pdfUrl: 'https://arxiv.org/pdf/2502.11089',
      arxivId: '2502.11089',
      publishedAt: '2025/02/16',
      keywords: ['sparse attention', 'long context', 'efficiency'],
      canonicalUrl: 'https://arxiv.org/abs/2502.11089',
    });
  });

  it('ignores identifiers that are not DOIs', () => {
    expect(readMeta(doc('<html><head><meta name="dc.identifier" content="ISBN 978"></head></html>')).doi).toBeUndefined();
  });
});

describe('htmlToMarkdown', () => {
  const convert = (html: string) => htmlToMarkdown(doc(`<html><body>${html}</body></html>`).body);

  it('keeps headings, lists, quotes and tables', () => {
    expect(
      convert(`<h2 id="a">安装 <a class="headerlink" href="#a">¶</a></h2><p>先看<b>这里</b>。</p>
        <ol start="3"><li>第三步<ul><li>细节一</li><li>细节二</li></ul></li><li><p>第四步</p><p>补充</p></li></ol>
        <blockquote><p>一句话</p><p>另一句</p></blockquote>
        <table><thead><tr><th>方案</th><th>速度</th></tr></thead><tbody><tr><td>A | B</td><td><p>快</p></td></tr></tbody></table>`),
    ).toBe(
      ['## 安装', '先看这里。', '3. 第三步\n   - 细节一\n   - 细节二\n4. 第四步\n\n   补充', '> 一句话\n>\n> 另一句', '| 方案 | 速度 |\n| --- | --- |\n| A \\| B | 快 |'].join('\n\n'),
    );
  });

  it('reads code the way sites really write it', () => {
    expect(convert('<pre><code class="hljs language-TS">const a = 1;\n  b();\n</code><button>复制</button></pre>')).toBe('```ts\nconst a = 1;\n  b();\n```');
    // Hexo: line numbers in one cell, lines ended by <br> in the other
    expect(
      convert(
        '<figure class="highlight python"><table><tr><td class="gutter"><pre><span class="line">1</span><br><span class="line">2</span><br></pre></td><td class="code"><pre><span class="line">def f():</span><br><span class="line">    pass</span><br></pre></td></tr></table></figure>',
      ),
    ).toBe('```python\ndef f():\n    pass\n```');
    // every line in its own element, numbers next to them
    expect(convert('<pre class="language-text"><div><span class="line-number">1</span>a</div><div><span class="line-number">2</span>b</div></pre>')).toBe('```\na\nb\n```');
    expect(convert('<pre>x\n```\ny</pre>')).toBe('````\nx\n```\ny\n````');
  });

  it('takes formulas as they were typed, once', () => {
    expect(
      convert('<p>能量 <span class="katex"><span class="katex-mathml"><math><semantics><mrow><mi>E</mi></mrow><annotation encoding="application/x-tex">E = mc^2</annotation></semantics></math></span><span class="katex-html" aria-hidden="true">E=mc2</span></span> 守恒</p>'),
    ).toBe('能量 $E = mc^2$ 守恒');
  });

  it('does not make tables out of layout', () => {
    expect(convert('<table><tr><td><h2>左边</h2><p>一段话</p></td><td><p>右边</p></td></tr></table>')).toBe('## 左边\n\n一段话\n\n右边');
    expect(convert('<table><tr><td>1.</td><td>标题</td></tr></table>')).toBe('1. 标题');
  });
});
