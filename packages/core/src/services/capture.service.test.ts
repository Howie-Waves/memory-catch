import { beforeEach, describe, expect, it } from 'vitest';
import { CaptureService, PAPER_FULLTEXT_DELAY_MS, PDF_UPLOAD_GRACE_MS } from './capture.service';
import { createExtractHandler } from '../extract/extract.job';
import { createTestContext, queuedJobs } from '../test/harness';
import { captureRequest, htmlTab, SAMPLE_PAGES } from '../test/fixtures';
import { makePdf } from '../test/pdf';

let t: ReturnType<typeof createTestContext>;
let service: CaptureService;

beforeEach(() => {
  t = createTestContext();
  service = new CaptureService(t.ctx);
});

const { sparse, rustAsync } = SAMPLE_PAGES;

describe('CaptureService.capture', () => {
  it('creates items in a session, indexes them and queues understanding', () => {
    const res = service.capture(
      captureRequest([htmlTab(sparse.url, sparse.title, sparse.text), htmlTab(rustAsync.url, rustAsync.title, rustAsync.text)]),
    );
    expect(res.results.map((r) => r.status)).toEqual(['created', 'created']);
    const [a, b] = res.results.map((r) => r.itemId!);
    const rowA = t.repos.items.getRow(a!)!;
    expect(rowA.kind).toBe('paper'); // guessed from arxiv.org
    expect(rowA.text).toContain('sparse attention');
    expect(rowA.last_session_id).toBe(res.sessionId);
    expect(t.repos.items.getRow(b!)!.kind).toBe('article'); // zhuanlan.zhihu.com
    const jobs = queuedJobs(t.repos).map((j) => `${j.type}:${j.item_id ?? j.session_id}`);
    expect(jobs).toEqual([`enrich:${a}`, `embed:${a}`, `enrich:${b}`, `embed:${b}`, `name_session:${res.sessionId}`]);
    const fts = t.repos.db.prepare('SELECT rowid FROM items_fts WHERE items_fts MATCH ?').pluck().all('"异步"');
    expect(fts).toEqual([b]);
  });

  it('merges the arXiv abstract page and its PDF into one item', () => {
    const res = service.capture(
      captureRequest([
        htmlTab('https://arxiv.org/abs/2502.11089', sparse.title, sparse.text),
        { url: 'https://arxiv.org/pdf/2502.11089v2', title: '2502.11089v2.pdf', content: { kind: 'pdf' } },
      ]),
    );
    const id = res.results[0]!.itemId!;
    expect(res.results[1]!.itemId).toBe(id);
    // the PDF is the full paper, so the extension is asked for it — but the item keeps linking to the abstract page
    expect(res.results[1]).toMatchObject({ status: 'updated', needsPdfUpload: true });
    const row = t.repos.items.getRow(id)!;
    expect(row.capture_count).toBe(1);
    expect(row.url).toBe('https://arxiv.org/abs/2502.11089');
    expect(queuedJobs(t.repos)).toContainEqual(expect.objectContaining({ type: 'extract', item_id: id, run_after: t.clock.now() + PDF_UPLOAD_GRACE_MS }));
  });

  const abstractPage = (pdfUrl = 'https://arxiv.org/pdf/2502.11089') => ({
    ...htmlTab('https://arxiv.org/abs/2502.11089', `[2502.11089] ${sparse.title}`, sparse.text),
    content: { kind: 'html' as const, text: sparse.text, meta: { pdfUrl, arxivId: '2502.11089', authors: ['Jingyang Yuan'] } },
  });
  const fullPaper = makePdf(
    Array.from({ length: 40 }, (_, i) => `Section ${i + 1}. NSA combines compressed attention, selected attention and sliding window attention with a learned gate.`),
    { title: '' },
  );

  it('fetches the full text of a paper saved from its abstract page, keeping title and link', async () => {
    const res = service.capture(captureRequest([abstractPage()]));
    const id = res.results[0]!.itemId!;
    expect(t.repos.items.getRow(id)!.title).toBe(sparse.title); // "[2502.11089] " is dropped
    expect(queuedJobs(t.repos)).toContainEqual(expect.objectContaining({ type: 'extract', item_id: id, run_after: t.clock.now() + PAPER_FULLTEXT_DELAY_MS }));

    const requested: string[] = [];
    const handler = createExtractHandler(t.ctx, service, {
      fetchImpl: (async (url: string) => {
        requested.push(url);
        return new Response(new Uint8Array(fullPaper), { headers: { 'content-type': 'application/pdf' } });
      }) as typeof fetch,
    });
    t.runner.register(handler);
    t.clock.advance(PAPER_FULLTEXT_DELAY_MS);
    await t.runner.drain();
    expect(requested).toEqual(['https://arxiv.org/pdf/2502.11089']);
    const row = t.repos.items.getRow(id)!;
    expect(row.text).toContain('Section 40. NSA combines');
    expect(row.content_source).toBe('pdf');
    expect(row.url).toBe('https://arxiv.org/abs/2502.11089');
    expect(row.title).toBe(sparse.title);
    expect(JSON.parse(row.meta).authors).toEqual(['Jingyang Yuan']);
  });

  it('leaves the abstract alone when the PDF link leads to a login page', async () => {
    const id = service.capture(captureRequest([abstractPage('https://publisher.example/pdf/1')])).results[0]!.itemId!;
    t.runner.register(
      createExtractHandler(t.ctx, service, {
        fetchImpl: (async () => new Response('<html><body>Please sign in</body></html>', { headers: { 'content-type': 'text/html' } })) as typeof fetch,
      }),
    );
    t.clock.advance(PAPER_FULLTEXT_DELAY_MS);
    await t.runner.drain();
    const row = t.repos.items.getRow(id)!;
    expect(row.text).toBe(sparse.text);
    expect(row.extract_state).toBe('done');
  });

  it('does not let the abstract page replace the full text of a PDF saved earlier', async () => {
    const res = service.capture(captureRequest([{ url: 'https://arxiv.org/pdf/2502.11089', title: '2502.11089.pdf', content: { kind: 'pdf' } }]));
    const id = res.results[0]!.itemId!;
    await service.attachPdf(id, fullPaper);
    service.capture(captureRequest([abstractPage()]));
    const row = t.repos.items.getRow(id)!;
    expect(row.text).toContain('Section 40.');
    expect(row.url).toBe('https://arxiv.org/abs/2502.11089'); // the landing page becomes the link
    expect(row.title).toBe(sparse.title); // the placeholder file name is replaced
    expect(JSON.parse(row.meta)).toMatchObject({ arxivId: '2502.11089', authors: ['Jingyang Yuan'] });
  });

  it('is idempotent when the same request is retried', () => {
    const req = captureRequest([htmlTab(sparse.url, sparse.title, sparse.text)]);
    const first = service.capture(req);
    const second = service.capture(req);
    expect(second.sessionId).toBe(first.sessionId);
    const row = t.repos.items.getRow(first.results[0]!.itemId!)!;
    expect(row.capture_count).toBe(1);
    expect(queuedJobs(t.repos).filter((j) => j.type === 'enrich')).toHaveLength(1);
  });

  it('counts a recapture in a new session and reactivates archived items', () => {
    const first = service.capture(captureRequest([htmlTab(sparse.url, sparse.title, sparse.text)]));
    const id = first.results[0]!.itemId!;
    t.repos.items.update(id, { status: 'archived' });
    t.clock.advance(60_000);
    const second = service.capture(captureRequest([htmlTab(sparse.url + '?utm_source=x', sparse.title, sparse.text)]));
    expect(second.results[0]).toMatchObject({ itemId: id, status: 'updated' });
    const row = t.repos.items.getRow(id)!;
    expect(row.capture_count).toBe(2);
    expect(row.status).toBe('active');
    expect(row.last_session_id).toBe(second.sessionId);
    expect(row.last_captured_at).toBe(t.clock.now());
  });

  it('skips browser-internal pages and Memory-Catch itself', () => {
    const res = service.capture(
      captureRequest([
        htmlTab('chrome://settings', 'Settings', 'x'),
        htmlTab('http://localhost:7749/sessions/1', 'Memory-Catch', 'x'),
        htmlTab(sparse.url, sparse.title, sparse.text),
      ]),
    );
    expect(res.results.map((r) => [r.status, r.reason])).toEqual([
      ['skipped', 'restricted'],
      ['skipped', 'self'],
      ['created', undefined],
    ]);
  });

  it('does not re-run understanding when the text is unchanged', () => {
    service.capture(captureRequest([htmlTab(sparse.url, sparse.title, sparse.text)]));
    t.repos.db.prepare("UPDATE jobs SET state = 'done'").run();
    service.capture(captureRequest([htmlTab(sparse.url, sparse.title, sparse.text)]));
    expect(queuedJobs(t.repos)).toEqual([]);
    service.capture(captureRequest([htmlTab(sparse.url, sparse.title, sparse.text + ' Updated section.')]));
    expect(queuedJobs(t.repos).map((j) => j.type)).toEqual(['enrich', 'embed']);
  });

  it('gives a page saved by an earlier version its headings and code back, without asking the model again', () => {
    const flat = '安装\n\n先运行下面的命令。\n\nnpm install\n\n- 第一点\n- 第二点';
    const structured = '## 安装\n\n先运行下面的命令。\n\n```bash\nnpm install\n```\n\n1. 第一点\n2. 第二点';
    const url = 'https://example.com/setup';
    const id = service.capture(captureRequest([htmlTab(url, '安装指南', flat)])).results[0]!.itemId!;
    const before = t.repos.items.getRow(id)!;
    expect(before.text_format).toBe('plain');
    t.repos.items.update(id, { enrich_state: 'done', embed_state: 'done', enriched_hash: before.text_hash });
    t.repos.db.prepare('DELETE FROM jobs').run();

    const again = (text: string) => {
      const tab = htmlTab(url, '安装指南', text);
      return service.capture(captureRequest([{ ...tab, content: { ...tab.content, format: 'markdown' } as typeof tab.content }]));
    };
    again(structured);
    const after = t.repos.items.getRow(id)!;
    expect(after).toMatchObject({ text: structured, text_format: 'markdown', enrich_state: 'done', word_count: before.word_count });
    expect(after.enriched_hash).toBe(after.text_hash);
    expect(queuedJobs(t.repos).filter((job) => job.item_id === id)).toEqual([]);

    again(`${structured}\n\n新增的一段。`);
    expect(t.repos.items.getRow(id)!.enrich_state).toBe('pending');
  });

  it('keeps user tags and appends notes on recapture', () => {
    const first = service.capture(captureRequest([htmlTab(sparse.url, sparse.title, sparse.text, { note: '开题报告要引用' })]));
    const id = first.results[0]!.itemId!;
    t.repos.items.setUserTags(id, ['thesis']);
    service.capture(captureRequest([htmlTab(sparse.url, sparse.title, sparse.text + ' v2', { note: '第三章' })]));
    expect(t.repos.items.tags(id)).toEqual([{ tag: 'thesis', source: 'user' }]);
    expect(t.repos.items.getRow(id)!.note).toBe('开题报告要引用\n第三章');
  });

  it('asks for the PDF bytes and waits before downloading it itself', () => {
    const res = service.capture(
      captureRequest([{ url: 'https://example.org/paper.pdf', title: 'paper.pdf', content: { kind: 'pdf' } }]),
    );
    expect(res.results[0]).toMatchObject({ status: 'created', needsPdfUpload: true });
    const [job] = queuedJobs(t.repos);
    expect(job).toMatchObject({ type: 'extract', run_after: t.clock.now() + PDF_UPLOAD_GRACE_MS });
    expect(t.repos.items.getRow(res.results[0]!.itemId!)!.extract_state).toBe('pending');
  });

  it('extracts uploaded PDFs, replaces placeholder titles and queues understanding', async () => {
    const res = service.capture(
      captureRequest([{ url: 'https://example.org/kv.pdf', title: 'kv.pdf', content: { kind: 'pdf' } }]),
    );
    const id = res.results[0]!.itemId!;
    const pdf = makePdf(['KV cache quantization halves inference memory.', 'Group-wise INT4 keeps accuracy.'], {
      title: 'KV Cache Quantization',
      author: 'A. Researcher',
    });
    const summary = await service.attachPdf(id, pdf);
    expect(summary.title).toBe('KV Cache Quantization');
    expect(summary.processing.extract).toBe('done');
    const row = t.repos.items.getRow(id)!;
    expect(row.text).toContain('KV cache quantization halves inference memory.');
    expect(JSON.parse(row.meta).authors).toEqual(['A. Researcher']);
    expect(queuedJobs(t.repos).map((j) => j.type)).toEqual(['enrich', 'embed']); // pending extract was cancelled
  });

  it('rejects uploads that are not PDFs', async () => {
    const res = service.capture(captureRequest([{ url: 'https://example.org/x.pdf', content: { kind: 'pdf' } }]));
    await expect(service.attachPdf(res.results[0]!.itemId!, new TextEncoder().encode('hello'))).rejects.toMatchObject({
      code: 'bad_request',
    });
  });

  it('queues a server-side fetch for tabs without content', () => {
    const res = service.capture(
      captureRequest([{ url: 'https://example.org/sleeping-tab', title: 'Sleeping', content: { kind: 'unavailable', reason: 'discarded' } }]),
    );
    expect(queuedJobs(t.repos)).toMatchObject([{ type: 'extract', item_id: res.results[0]!.itemId }]);
  });

  it('emits item and session events', () => {
    service.capture(captureRequest([htmlTab(sparse.url, sparse.title, sparse.text)]));
    expect(t.events.map((e) => e.type)).toEqual(['item.updated', 'session.updated']);
  });
});
