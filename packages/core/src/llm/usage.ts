import type { LlmClient, LlmUsage } from './types';

/** Reports the usage of every finished call (streamed or not) to `onUsage`; errors are not counted. */
export function withUsage(client: LlmClient, onUsage: (usage: LlmUsage | undefined) => void): LlmClient {
  const report = (usage: LlmUsage | undefined) => {
    try {
      onUsage(usage);
    } catch {
      // bookkeeping must never break a model call
    }
  };
  return {
    format: client.format,
    model: client.model,
    providerKey: client.providerKey,
    async *stream(request) {
      for await (const event of client.stream(request)) {
        if (event.type === 'done') report(event.usage);
        yield event;
      }
    },
    async complete(request) {
      const result = await client.complete(request);
      report(result.usage);
      return result;
    },
    listModels: () => client.listModels(),
  };
}
