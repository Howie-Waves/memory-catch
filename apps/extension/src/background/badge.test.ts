import { describe, expect, it } from 'vitest';
import { ApiError } from '@memory-catch/client';
import { createChromeMock } from '../test/chrome-mock';
import { t } from '../shared/i18n';
import { Badge } from './badge';
import { checkService, type ServerState } from './service';

describe('Badge', () => {
  it('says the one thing that matters most, and marks tabs that are safe to close', async () => {
    const mock = createChromeMock({ tabs: [] });
    const now = { pending: 0, server: 'online' as ServerState, paused: false };
    const badge = new Badge({ chrome: mock.chrome, pending: async () => now.pending, serverState: () => now.server, paused: async () => now.paused });
    const shown = async () => (await badge.refresh(), mock.badge.get(null));
    expect(await shown()).toBe('');
    now.paused = true;
    expect(await shown()).toBe(t.badgePaused);
    now.pending = 3;
    expect(await shown()).toBe('3');
    now.server = 'waiting';
    expect(await shown()).toBe('!');
    await badge.safe(7);
    expect(mock.badge.get(7)).toBe('✓');
    expect(mock.badge.get(null)).toBe('!');
  });
});

describe('checkService', () => {
  const service = (answer: () => unknown) => ({ http: { request: async () => answer() } }) as unknown as Parameters<typeof checkService>[0];
  const fail = (error: Error) => () => {
    throw error;
  };

  it('tells a service that is down from one that does not know this extension', async () => {
    expect(await checkService(service(() => ({ ok: true, llm: { configured: false } })))).toEqual({ state: 'online', llmConfigured: false });
    expect(await checkService(service(fail(new ApiError(403, 'extension_not_paired', ''))))).toEqual({ state: 'waiting', llmConfigured: null });
    expect(await checkService(service(fail(new ApiError(0, 'network', ''))))).toEqual({ state: 'offline', llmConfigured: null });
    expect(await checkService(service(() => 'some other program on this port'))).toEqual({ state: 'offline', llmConfigured: null });
  });
});
