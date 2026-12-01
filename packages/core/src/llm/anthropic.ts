import Anthropic from '@anthropic-ai/sdk';
import { LlmError, codeForStatus, shortDetail } from './errors';
import { stripThinking, ThinkFilter } from './think-filter';
import {
  collect,
  providerKeyOf,
  type AssistantMessage,
  type LlmClient,
  type LlmCompletion,
  type LlmEndpoint,
  type LlmMessage,
  type LlmRequest,
  type LlmStreamEvent,
  type StopReason,
} from './types';

export interface AdapterOptions {
  timeoutMs?: number;
  maxRetries?: number;
}

function isOfficialHost(baseUrl: string): boolean {
  try {
    return new URL(baseUrl).hostname === 'api.anthropic.com';
  } catch {
    return false;
  }
}

export function toAnthropicError(error: unknown): LlmError {
  if (error instanceof LlmError) return error;
  if (error instanceof Anthropic.APIUserAbortError) return new LlmError('aborted');
  if (error instanceof Anthropic.APIConnectionTimeoutError) return new LlmError('timeout');
  if (error instanceof Anthropic.APIConnectionError) return new LlmError('connection', shortDetail(error));
  if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError) {
    return new LlmError('auth', shortDetail(error), error.status);
  }
  if (error instanceof Anthropic.NotFoundError) return new LlmError('not_found', shortDetail(error), 404);
  if (error instanceof Anthropic.RateLimitError) return new LlmError('rate_limit', shortDetail(error), 429);
  if (error instanceof Anthropic.BadRequestError) return new LlmError('bad_request', shortDetail(error), 400);
  if (error instanceof Anthropic.APIError) return new LlmError(codeForStatus(error.status), shortDetail(error), error.status);
  if (error instanceof Error && error.name === 'AbortError') return new LlmError('aborted');
  return new LlmError('unknown', shortDetail(error));
}

function mapStopReason(reason: Anthropic.Message['stop_reason']): StopReason {
  switch (reason) {
    case 'end_turn':
    case 'stop_sequence':
      return 'end';
    case 'tool_use':
      return 'tool_use';
    case 'max_tokens':
      return 'max_tokens';
    case 'refusal':
      return 'refusal';
    default:
      return 'other';
  }
}

/**
 * Adapter for the Anthropic Messages API and any third-party endpoint that
 * speaks it (DeepSeek, Kimi, GLM, CC Switch proxy…). Uses the official SDK.
 */
export class AnthropicLlm implements LlmClient {
  readonly format = 'anthropic' as const;
  readonly model: string;
  readonly providerKey: string;
  private readonly client: Anthropic;

  constructor(endpoint: LlmEndpoint, opts: AdapterOptions = {}) {
    this.model = endpoint.model;
    this.providerKey = providerKeyOf(endpoint);
    const key = endpoint.apiKey?.trim() || 'not-needed';
    // Credentials are always explicit so the SDK never falls back to ANTHROPIC_* environment
    // variables or local auth profiles of the machine running Memory-Catch.
    this.client = new Anthropic({
      baseURL: endpoint.baseUrl.replace(/\/+$/, ''),
      apiKey: key,
      // third-party gateways differ in which header they read; send both forms
      defaultHeaders: isOfficialHost(endpoint.baseUrl) ? undefined : { 'x-api-key': key },
      maxRetries: opts.maxRetries ?? 2,
      timeout: opts.timeoutMs ?? 120_000,
    });
  }

  private toParams(messages: LlmMessage[]): Anthropic.MessageParam[] {
    return messages.map((message): Anthropic.MessageParam => {
      if (message.role === 'user') return { role: 'user', content: message.content };
      if (message.role === 'tool_results') {
        return {
          role: 'user',
          content: message.results.map(
            (r): Anthropic.ToolResultBlockParam => ({
              type: 'tool_result',
              tool_use_id: r.toolCallId,
              content: r.content,
              ...(r.isError ? { is_error: true } : {}),
            }),
          ),
        };
      }
      if (message.rawFormat === 'anthropic' && Array.isArray(message.raw)) {
        return { role: 'assistant', content: message.raw as Anthropic.ContentBlockParam[] };
      }
      const blocks: Anthropic.ContentBlockParam[] = [];
      if (message.content) blocks.push({ type: 'text', text: message.content });
      for (const call of message.toolCalls ?? []) {
        blocks.push({ type: 'tool_use', id: call.id, name: call.name, input: (call.input ?? {}) as Record<string, unknown> });
      }
      if (!blocks.length) blocks.push({ type: 'text', text: '…' });
      return { role: 'assistant', content: blocks };
    });
  }

  async *stream(request: LlmRequest): AsyncIterable<LlmStreamEvent> {
    try {
      const stream = this.client.messages.stream(
        {
          model: this.model,
          max_tokens: request.maxTokens ?? 4096,
          system: request.system,
          messages: this.toParams(request.messages),
          ...(request.tools?.length
            ? {
                tools: request.tools.map(
                  (tool): Anthropic.Tool => ({
                    name: tool.name,
                    description: tool.description,
                    input_schema: tool.inputSchema as Anthropic.Tool.InputSchema,
                  }),
                ),
              }
            : {}),
        },
        { signal: request.signal },
      );
      // some Anthropic-compatible gateways inline <think> reasoning into text blocks
      const thinkFilter = new ThinkFilter();
      for await (const event of stream) {
        if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
          const visible = thinkFilter.push(event.delta.text);
          if (visible) yield { type: 'text', delta: visible };
        }
      }
      const tail = thinkFilter.flush();
      if (tail) yield { type: 'text', delta: tail };
      const final = await stream.finalMessage();
      const text = stripThinking(
        final.content
          .filter((b): b is Anthropic.TextBlock => b.type === 'text')
          .map((b) => b.text)
          .join(''),
      );
      const toolCalls = final.content
        .filter((b): b is Anthropic.ToolUseBlock => b.type === 'tool_use')
        .map((b) => ({ id: b.id, name: b.name, input: b.input }));
      const message: AssistantMessage = {
        role: 'assistant',
        content: text,
        ...(toolCalls.length ? { toolCalls } : {}),
        raw: final.content,
        rawFormat: 'anthropic',
      };
      yield {
        type: 'done',
        message,
        stopReason: mapStopReason(final.stop_reason),
        usage: { inputTokens: final.usage.input_tokens, outputTokens: final.usage.output_tokens },
      };
    } catch (error) {
      throw toAnthropicError(error);
    }
  }

  complete(request: Omit<LlmRequest, 'tools'>): Promise<LlmCompletion> {
    return collect(this.stream(request));
  }

  async listModels(): Promise<string[]> {
    try {
      const ids: string[] = [];
      for await (const model of this.client.models.list({ limit: 100 })) {
        ids.push(model.id);
        if (ids.length >= 500) break;
      }
      return ids;
    } catch (error) {
      throw toAnthropicError(error);
    }
  }
}
