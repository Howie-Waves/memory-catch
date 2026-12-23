import { describe, expect, it } from 'vitest';
import { createChromeMock } from '../test/chrome-mock';
import { t } from '../shared/i18n';
import { Finder, withMatches } from './find';

const SERVER = 'http://localhost:7749';

function setup() {
  const mock = createChromeMock({ tabs: [{ id: 1, windowId: 1, url: 'https://x.com', active: true }] });
  const asked: string[] = [];
  const finder = new Finder({
    chrome: mock.chrome,
    serverUrl: async () => SERVER,
    apiFor: () => ({
      async search({ q }) {
        asked.push(q);
        if (q === 'down') throw new Error('offline');
        return {
          hits: [{ item: { id: 5, url: 'https://arxiv.org/abs/1', title: 'KV Cache <fast> & "small"', domain: 'arxiv.org', lastCapturedAt: '2026-11-29T08:00:00.000Z' } }],
          history: [{ itemId: null, url: 'https://recipes.example/1', title: '黄油曲奇', domain: 'recipes.example', lastVisitAt: '2026-11-28T08:00:00.000Z' }],
          terms: ['kv', 'cache'],
        } as never;
      },
      markOpened: async () => ({}) as never,
    }),
  });
  return { mock, finder, asked };
}

describe('address bar', () => {
  it('suggests saved and visited pages, with everything that is not markup escaped', async () => {
    const { finder, mock } = setup();
    const suggestions = await finder.suggest(' KV <cache> ');
    expect(suggestions!.map((s) => s.content)).toEqual(['https://arxiv.org/abs/1', 'https://recipes.example/1']);
    expect(suggestions![0]!.description).toBe('<match>KV</match> <match>Cache</match> &lt;fast&gt; &amp; &quot;small&quot; <dim>– arxiv.org</dim>');
    expect(suggestions![1]!.description).toContain(t.onlyVisited);
    expect(mock.omnibox.suggestion).toContain('<match>KV &lt;cache&gt;</match>');
  });

  it('searches once for what is typed fast, and says nothing when the service is down', async () => {
    const { finder, asked } = setup();
    const answers = await Promise.all(['k', 'kv', 'kv c'].map((text) => finder.suggest(text)));
    expect(asked).toEqual(['kv c']);
    expect(answers.map((a) => a?.length ?? null)).toEqual([null, null, 2]);
    expect(await finder.suggest('')).toEqual([]);
    expect(await finder.suggest('down')).toEqual([]);
  });

  it('opens a suggestion, and searches for anything else', async () => {
    const { finder, mock } = setup();
    await finder.enter('https://arxiv.org/abs/1', 'currentTab');
    expect(mock.openTabs()[0]!.url).toBe('https://arxiv.org/abs/1');
    await finder.enter('上周的 论文', 'newForegroundTab');
    await finder.enter('https://a.com 是什么', 'newBackgroundTab');
    expect(mock.created).toEqual([
      { url: `${SERVER}/search?q=${encodeURIComponent('上周的 论文')}`, active: true },
      { url: `${SERVER}/search?q=${encodeURIComponent('https://a.com 是什么')}`, active: false },
    ]);
  });

  it('marks nothing without words to mark', () => {
    expect(withMatches("it's", [])).toBe('it&apos;s');
  });
});
