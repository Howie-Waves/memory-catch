import { LlmError } from './errors';
import {
  collect,
  type AssistantMessage,
  type LlmClient,
  type LlmCompletion,
  type LlmRequest,
  type LlmStreamEvent,
  type StopReason,
} from './types';

export interface ScriptStep {
  text?: string;
  toolCalls?: { name: string; input: unknown; inputError?: string }[];
  stopReason?: StopReason;
  error?: LlmError;
  /** Wait before answering (lets tests abort mid-stream). */
  delayMs?: number;
}

export type Script = ScriptStep[] | ((request: LlmRequest, index: number) => ScriptStep);

let callCounter = 0;

/** Deterministic, scriptable model for unit tests. Records every request it receives. */
export class ScriptedLlm implements LlmClient {
  readonly format = 'fake' as const;
  readonly model: string;
  readonly providerKey: string;
  readonly requests: LlmRequest[] = [];
  private index = 0;

  constructor(
    private readonly script: Script,
    model = 'scripted-model',
  ) {
    this.model = model;
    this.providerKey = `fake|scripted|${model}`;
  }

  async *stream(request: LlmRequest): AsyncIterable<LlmStreamEvent> {
    this.requests.push(structuredClone({ ...request, signal: undefined }));
    const step = typeof this.script === 'function' ? this.script(request, this.index) : this.script[this.index];
    this.index++;
    if (!step) throw new LlmError('unknown', 'script exhausted');
    if (step.delayMs) {
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(resolve, step.delayMs);
        request.signal?.addEventListener('abort', () => {
          clearTimeout(timer);
          reject(new LlmError('aborted'));
        });
      });
    }
    if (request.signal?.aborted) throw new LlmError('aborted');
    if (step.error) throw step.error;
    const text = step.text ?? '';
    for (let i = 0; i < text.length; i += 6) yield { type: 'text', delta: text.slice(i, i + 6) };
    const toolCalls = (step.toolCalls ?? []).map((call) => ({ id: `call_${++callCounter}`, ...call }));
    const message: AssistantMessage = { role: 'assistant', content: text, ...(toolCalls.length ? { toolCalls } : {}) };
    yield {
      type: 'done',
      message,
      stopReason: step.stopReason ?? (toolCalls.length ? 'tool_use' : 'end'),
      usage: { inputTokens: 10, outputTokens: text.length },
    };
  }

  complete(request: Omit<LlmRequest, 'tools'>): Promise<LlmCompletion> {
    return collect(this.stream(request));
  }

  async listModels(): Promise<string[]> {
    return [this.model];
  }
}
