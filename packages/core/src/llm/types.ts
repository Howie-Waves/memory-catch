import type { ProviderFormat } from '@memory-catch/contract';

export interface LlmEndpoint {
  format: ProviderFormat;
  baseUrl: string;
  apiKey: string | null;
  model: string;
}

export interface LlmToolSpec {
  name: string;
  description: string;
  /** JSON Schema of the tool input (type: object). */
  inputSchema: Record<string, unknown>;
}

export interface LlmToolCall {
  id: string;
  name: string;
  input: unknown;
  /** Set when the provider returned arguments that are not valid JSON. */
  inputError?: string;
}

export interface LlmToolResult {
  toolCallId: string;
  name: string;
  content: string;
  isError?: boolean;
}

export interface AssistantMessage {
  role: 'assistant';
  content: string;
  toolCalls?: LlmToolCall[];
  /** Provider-native payload, replayed verbatim to the same provider (thinking blocks, reasoning_content…). */
  raw?: unknown;
  rawFormat?: ProviderFormat;
}

/** Provider-neutral conversation format; adapters translate it to each wire format. */
export type LlmMessage = { role: 'user'; content: string } | AssistantMessage | { role: 'tool_results'; results: LlmToolResult[] };

export interface LlmRequest {
  system: string;
  messages: LlmMessage[];
  tools?: LlmToolSpec[];
  maxTokens?: number;
  signal?: AbortSignal;
}

export type StopReason = 'end' | 'tool_use' | 'max_tokens' | 'refusal' | 'other';

export interface LlmUsage {
  inputTokens: number;
  outputTokens: number;
}

export type LlmStreamEvent =
  | { type: 'text'; delta: string }
  | { type: 'done'; message: AssistantMessage; stopReason: StopReason; usage?: LlmUsage };

export interface LlmCompletion {
  text: string;
  stopReason: StopReason;
  usage?: LlmUsage;
}

export interface LlmClient {
  readonly format: ProviderFormat | 'fake';
  readonly model: string;
  /** Identifies provider + endpoint + model; raw payloads only replay when this matches. */
  readonly providerKey: string;
  stream(request: LlmRequest): AsyncIterable<LlmStreamEvent>;
  complete(request: Omit<LlmRequest, 'tools'>): Promise<LlmCompletion>;
  listModels(): Promise<string[]>;
}

export function providerKeyOf(endpoint: LlmEndpoint): string {
  return `${endpoint.format}|${endpoint.baseUrl.replace(/\/+$/, '')}|${endpoint.model}`;
}

/** Drains a stream into a completion (used for non-interactive calls such as enrichment). */
export async function collect(stream: AsyncIterable<LlmStreamEvent>): Promise<LlmCompletion> {
  let text = '';
  for await (const event of stream) {
    if (event.type === 'text') text += event.delta;
    else return { text: text || event.message.content, stopReason: event.stopReason, usage: event.usage };
  }
  return { text, stopReason: 'other' };
}
