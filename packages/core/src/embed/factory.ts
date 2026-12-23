import type { EmbeddingConfig } from '../services/settings.service';
import { FakeEmbedder } from './fake';
import { LocalEmbedder, type LocalEmbedderOptions } from './local';
import { OpenAiEmbedder } from './openai';
import type { Embedder } from './types';

export function createEmbedder(config: EmbeddingConfig, local: LocalEmbedderOptions): Embedder | null {
  switch (config.mode) {
    case 'off':
      return null;
    case 'fake':
      return new FakeEmbedder(1024); // with fewer places, unrelated words often share one, and topics get mixed up
    case 'openai':
      return config.openai ? new OpenAiEmbedder(config.openai) : null;
    case 'local':
    default:
      return new LocalEmbedder(config.localModel, local);
  }
}
