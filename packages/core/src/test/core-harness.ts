import type { ChatEvent, ChatRequestInput } from '@memory-catch/contract';
import { createCore, type CoreOptions } from '../core';
import { FakeEmbedder } from '../embed/fake';
import { ManualClock } from '../util/clock';
import { silentLogger } from '../util/logger';

/** A full core on an in-memory database with a manual clock. */
export function createTestCore(overrides: Partial<CoreOptions> = {}) {
  const clock = new ManualClock();
  const core = createCore({
    dataDir: '/tmp/memory-catch-test',
    dbPath: ':memory:',
    clock,
    logger: silentLogger,
    embedder: new FakeEmbedder(),
    selfOrigins: ['http://localhost:7749'],
    runner: { backoffMs: [1_000, 2_000, 3_000] },
    ...overrides,
  });
  return { core, clock };
}

export async function chatOnce(core: ReturnType<typeof createCore>, request: ChatRequestInput, signal?: AbortSignal) {
  const events: ChatEvent[] = [];
  await core.chat.send(request, (event) => events.push(event), signal);
  const done = events.find((e): e is Extract<ChatEvent, { type: 'done' }> => e.type === 'done');
  const start = events.find((e): e is Extract<ChatEvent, { type: 'start' }> => e.type === 'start');
  return { events, done: done!, conversationId: start!.conversationId, types: events.map((e) => e.type) };
}
