import { describe, expect, it } from 'vitest';
import { parseHTML } from 'linkedom';
import { extractArticle, readMeta } from './index';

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
