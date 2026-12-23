import type { EmbedderState, EmbedderStatus } from '@memory-catch/contract';
import OpenAI from 'openai';
import { toOpenAiError } from '../llm/openai';
import { errorMessage } from '../util/errors';
import { normalizeVector, type Embedder, type EmbedKind } from './types';

/** Several providers cap embedding batches at 10 inputs. */
const BATCH = 10;

/** Embeddings through any OpenAI-compatible /embeddings endpoint (SiliconFlow, DashScope, Ollama, OpenAI…). */
export class OpenAiEmbedder implements Embedder {
  readonly mode = 'openai' as const;
  readonly id: string;
  readonly minSimilarity = 0.35;
  readonly strongSimilarity = 0.62;
  readonly similarityWindow = 0.14;
  private readonly client: OpenAI;
  private state: EmbedderState = 'idle';
  private message: string | null = null;

  constructor(private readonly endpoint: { baseUrl: string; model: string; apiKey: string | null }) {
    this.id = `openai:${endpoint.baseUrl.replace(/\/+$/, '')}:${endpoint.model}`;
    this.client = new OpenAI({
      baseURL: endpoint.baseUrl.replace(/\/+$/, ''),
      apiKey: endpoint.apiKey?.trim() || 'not-needed',
      organization: null,
      project: null,
      maxRetries: 2,
      timeout: 60_000,
    });
  }

  status(): EmbedderStatus {
    return { mode: 'openai', state: this.state, model: this.endpoint.model, progress: null, message: this.message };
  }

  async embed(texts: string[], _kind: EmbedKind): Promise<Float32Array[]> {
    const out: Float32Array[] = [];
    try {
      for (let i = 0; i < texts.length; i += BATCH) {
        const response = await this.client.embeddings.create({ model: this.endpoint.model, input: texts.slice(i, i + BATCH) });
        const sorted = [...response.data].sort((a, b) => a.index - b.index);
        out.push(...sorted.map((d) => normalizeVector(d.embedding)));
      }
      this.state = 'ready';
      this.message = null;
      return out;
    } catch (error) {
      const mapped = toOpenAiError(error);
      this.state = 'error';
      this.message = errorMessage(mapped);
      throw mapped;
    }
  }
}
