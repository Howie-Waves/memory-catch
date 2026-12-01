import { describe, expect, it } from 'vitest';
import { isCapturableUrl, normalizeUrl } from './normalize';

const key = (u: string) => normalizeUrl(u).urlKey;

describe('normalizeUrl', () => {
  it('removes tracking params and sorts the remaining ones', () => {
    expect(key('https://example.com/post?utm_source=x&b=2&a=1&fbclid=zzz')).toBe('https://example.com/post?a=1&b=2');
  });

  it('drops plain anchors but keeps SPA route fragments', () => {
    expect(key('https://docs.rs/tokio/latest/tokio/#features')).toBe('https://docs.rs/tokio/latest/tokio');
    expect(key('https://app.example.com/#/settings/profile')).toBe('https://app.example.com/#/settings/profile');
  });

  it('ignores www, scheme, default port and trailing slash', () => {
    const a = key('http://www.Example.com:80/Docs/');
    const b = key('https://example.com/Docs');
    expect(a).toBe(b);
  });

  it('keeps path case and meaningful params', () => {
    expect(key('https://example.com/A?q=Rust')).toBe('https://example.com/A?q=Rust');
    expect(key('https://example.com/A')).not.toBe(key('https://example.com/a'));
  });

  it('treats arXiv abs, pdf, html and versions as one paper', () => {
    const k = key('https://arxiv.org/abs/2401.12345');
    expect(k).toBe('arxiv:2401.12345');
    expect(key('https://arxiv.org/pdf/2401.12345v2')).toBe(k);
    expect(key('https://arxiv.org/pdf/2401.12345v3.pdf')).toBe(k);
    expect(key('https://www.arxiv.org/html/2401.12345v1/')).toBe(k);
    expect(key('https://arxiv.org/abs/cs/0112017v1')).toBe('arxiv:cs/0112017');
  });

  it('treats OpenReview forum and pdf as one paper', () => {
    expect(key('https://openreview.net/forum?id=AbC123')).toBe('openreview:AbC123');
    expect(key('https://openreview.net/pdf?id=AbC123')).toBe('openreview:AbC123');
  });

  it('reports the domain without www', () => {
    expect(normalizeUrl('https://www.github.com/a/b').domain).toBe('github.com');
    expect(normalizeUrl('https://arxiv.org/abs/2401.12345').domain).toBe('arxiv.org');
  });

  it('survives garbage input', () => {
    expect(normalizeUrl('not a url').urlKey).toBe('not a url');
  });
});

describe('isCapturableUrl', () => {
  it('accepts http(s) and rejects browser-internal pages', () => {
    expect(isCapturableUrl('https://example.com')).toBe(true);
    expect(isCapturableUrl('http://localhost:3000/x')).toBe(true);
    for (const u of ['chrome://settings', 'edge://flags', 'about:blank', 'chrome-extension://abc/popup.html', 'file:///tmp/a.html', 'view-source:https://a.com', 'data:text/html,hi', '']) {
      expect(isCapturableUrl(u), u).toBe(false);
    }
  });
});
