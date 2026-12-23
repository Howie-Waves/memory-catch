import type { EmbedderState, EmbedderStatus } from '@memory-catch/contract';
import { errorMessage } from '../util/errors';
import { centresFor } from './centres';
import type { Embedder, EmbedKind, LanguageCentres } from './types';

interface FeatureExtractor {
  (texts: string[], options: { pooling: 'mean'; normalize: boolean }): Promise<{ data: Float32Array; dims: number[] }>;
  dispose?: () => Promise<void>;
}

export interface LocalEmbedderOptions {
  cacheDir: string;
  /** Hugging Face mirror, e.g. https://hf-mirror.com */
  remoteHost?: string;
}

/**
 * Runs a multilingual sentence-embedding model locally (ONNX via transformers.js).
 * Free, offline after the first download, and private. Loaded lazily on first use.
 */
export class LocalEmbedder implements Embedder {
  readonly mode = 'local' as const;
  readonly id: string;
  readonly minSimilarity: number;
  readonly strongSimilarity: number;
  readonly similarityWindow: number;
  readonly centres: LanguageCentres | undefined;
  private extractor: Promise<FeatureExtractor> | null = null;
  private state: EmbedderState = 'idle';
  private progress: number | null = null;
  private message: string | null = null;
  private readonly listeners = new Set<(status: EmbedderStatus) => void>();

  constructor(
    private readonly model: string,
    private readonly opts: LocalEmbedderOptions,
  ) {
    this.id = `local:${model}`;
    this.centres = centresFor(model);
    if (this.centres) {
      // relative to the language centres (`pnpm eval:search`): the right page nearly always scores ≥ 0.24, also
      // across languages; when the library has nothing on the subject, the best page scores ≤ 0.22
      this.minSimilarity = 0.23;
      this.strongSimilarity = 0.5;
      this.similarityWindow = 0.25;
    } else {
      // e5-family models compress plain cosine similarity into a narrow band (unrelated 0.72–0.83)
      const e5 = /e5/i.test(model);
      this.minSimilarity = e5 ? 0.84 : 0.35;
      this.strongSimilarity = e5 ? 0.9 : 0.62;
      this.similarityWindow = e5 ? 0.045 : 0.14;
    }
  }

  status(): EmbedderStatus {
    return { mode: 'local', state: this.state, model: this.model, progress: this.progress, message: this.message };
  }

  onStatus(listener: (status: EmbedderStatus) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  async embed(texts: string[], kind: EmbedKind): Promise<Float32Array[]> {
    if (!texts.length) return [];
    const extractor = await this.load();
    const prefix = /e5/i.test(this.model) ? (kind === 'query' ? 'query: ' : 'passage: ') : '';
    const output = await extractor(texts.map((t) => prefix + t), { pooling: 'mean', normalize: true });
    const dims = output.dims.at(-1) ?? 0;
    return texts.map((_, i) => Float32Array.from(output.data.subarray(i * dims, (i + 1) * dims)));
  }

  async dispose(): Promise<void> {
    const extractor = await this.extractor?.catch(() => null);
    await extractor?.dispose?.();
    this.extractor = null;
  }

  private load(): Promise<FeatureExtractor> {
    this.extractor ??= this.create().catch((error: unknown) => {
      this.extractor = null;
      this.setState('error', null, `向量模型加载失败：${errorMessage(error)}`);
      throw error;
    });
    return this.extractor;
  }

  private async create(): Promise<FeatureExtractor> {
    this.setState('loading', 0, '正在准备本地向量模型（首次使用需要下载）');
    const { pipeline, env } = await import('@huggingface/transformers');
    env.cacheDir = this.opts.cacheDir;
    if (this.opts.remoteHost) env.remoteHost = this.opts.remoteHost.replace(/\/?$/, '/');
    const files = new Map<string, { loaded: number; total: number }>();
    const extractor = (await pipeline('feature-extraction', this.model, {
      dtype: 'q8',
      progress_callback: (info: { status?: string; file?: string; loaded?: number; total?: number }) => {
        if (info.status !== 'progress' || !info.file || !info.total) return;
        files.set(info.file, { loaded: info.loaded ?? 0, total: info.total });
        let loaded = 0;
        let total = 0;
        for (const f of files.values()) {
          loaded += f.loaded;
          total += f.total;
        }
        const progress = total ? Math.min(1, loaded / total) : null;
        if (progress === null || this.progress === null || progress - this.progress >= 0.02 || progress === 1) {
          this.setState('loading', progress, '正在下载本地向量模型');
        }
      },
    } as Record<string, unknown>)) as unknown as FeatureExtractor;
    this.setState('ready', null, null);
    return extractor;
  }

  private setState(state: EmbedderState, progress: number | null, message: string | null): void {
    this.state = state;
    this.progress = progress;
    this.message = message;
    const status = this.status();
    for (const listener of this.listeners) listener(status);
  }
}
