import OpenAI from 'openai';
import type { AdapterOptions } from './anthropic';
import { LlmError, codeForStatus, shortDetail } from './errors';
import { ThinkFilter } from './think-filter';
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
  type LlmToolCall,
  type StopReason,
} from './types';

type ChatParam = OpenAI.Chat.Completions.ChatCompletionMessageParam;

export function toOpenAiError(error: unknown): LlmError {
  if (error instanceof LlmError) return error;
  if (error instanceof OpenAI.APIUserAbortError) return new LlmError('aborted');
  if (error instanceof OpenAI.APIConnectionTimeoutError) return new LlmError('timeout');
  if (error instanceof OpenAI.APIConnectionError) return new LlmError('connection', shortDetail(error));
  if (error instanceof OpenAI.AuthenticationError || error instanceof OpenAI.PermissionDeniedError) {
    return new LlmError('auth', shortDetail(error), error.status);
  }
  if (error instanceof OpenAI.NotFoundError) return new LlmError('not_found', shortDetail(error), 404);
  if (error instanceof OpenAI.RateLimitError) return new LlmError('rate_limit', shortDetail(error), 429);
  if (error instanceof OpenAI.BadRequestError) return new LlmError('bad_request', shortDetail(error), 400);
  if (error instanceof OpenAI.APIError) return new LlmError(codeForStatus(error.status), shortDetail(error), error.status);
  if (error instanceof Error && error.name === 'AbortError') return new LlmError('aborted');
  return new LlmError('unknown', shortDetail(error));
}

function isOfficialHost(baseUrl: string): boolean {
  try {
    return new URL(baseUrl).hostname === 'api.openai.com';
  } catch {
    return false;
  }
}

interface PartialCall {
  id: string;
  name: string;
  args: string;
}

/**
 * Adapter for OpenAI-compatible Chat Completions endpoints (OpenAI, DeepSeek,
 * Qwen, StepFun, SiliconFlow, OpenRouter, Ollama…). Uses the official SDK.
 */
export class OpenAiLlm implements LlmClient {
  readonly format = 'openai' as const;
  readonly model: string;
  readonly providerKey: string;
  private readonly client: OpenAI;
  private readonly official: boolean;

  constructor(endpoint: LlmEndpoint, opts: AdapterOptions = {}) {
    this.model = endpoint.model;
    this.providerKey = providerKeyOf(endpoint);
    this.official = isOfficialHost(endpoint.baseUrl);
    // explicit values so OPENAI_* environment variables never leak in
    this.client = new OpenAI({
      baseURL: endpoint.baseUrl.replace(/\/+$/, ''),
      apiKey: endpoint.apiKey?.trim() || 'not-needed',
      organization: null,
      project: null,
      maxRetries: opts.maxRetries ?? 2,
      timeout: opts.timeoutMs ?? 120_000,
    });
  }

  private toParams(system: string, messages: LlmMessage[]): ChatParam[] {
    const out: ChatParam[] = [{ role: 'system', content: system }];
    for (const message of messages) {
      if (message.role === 'user') {
        out.push({ role: 'user', content: message.content });
      } else if (message.role === 'tool_results') {
        for (const r of message.results) out.push({ role: 'tool', tool_call_id: r.toolCallId, content: r.content });
      } else {
        const param: OpenAI.Chat.Completions.ChatCompletionAssistantMessageParam = {
          role: 'assistant',
          content: message.content || null,
        };
        if (message.toolCalls?.length) {
          param.tool_calls = message.toolCalls.map((call) => ({
            id: call.id,
            type: 'function' as const,
            function: { name: call.name, arguments: JSON.stringify(call.input ?? {}) },
          }));
        }
        // some reasoning models require their reasoning to be passed back within a tool loop
        const reasoning = message.rawFormat === 'openai' ? (message.raw as { reasoning_content?: string } | undefined)?.reasoning_content : undefined;
        if (reasoning) (param as unknown as Record<string, unknown>).reasoning_content = reasoning;
        out.push(param);
      }
    }
    return out;
  }

  async *stream(request: LlmRequest): AsyncIterable<LlmStreamEvent> {
    try {
      const limit = request.maxTokens ?? 4096;
      const stream = await this.client.chat.completions.create(
        {
          model: this.model,
          messages: this.toParams(request.system, request.messages),
          stream: true,
          // official OpenAI only reports usage when asked; compatible providers mostly send it anyway,
          // and some older ones reject unknown options
          ...(this.official ? { max_completion_tokens: limit, stream_options: { include_usage: true } } : { max_tokens: limit }),
          ...(request.tools?.length
            ? {
                tools: request.tools.map((tool) => ({
                  type: 'function' as const,
                  function: { name: tool.name, description: tool.description, parameters: tool.inputSchema },
                })),
              }
            : {}),
        },
        { signal: request.signal },
      );

      const thinkFilter = new ThinkFilter();
      let text = '';
      let reasoning = '';
      let finish: string | null = null;
      let usage: { inputTokens: number; outputTokens: number } | undefined;
      const calls: PartialCall[] = [];

      for await (const chunk of stream) {
        if (chunk.usage) usage = { inputTokens: chunk.usage.prompt_tokens, outputTokens: chunk.usage.completion_tokens };
        const choice = chunk.choices?.[0];
        if (!choice) continue;
        const delta = choice.delta;
        if (delta?.content) {
          const visible = thinkFilter.push(delta.content);
          if (visible) {
            text += visible;
            yield { type: 'text', delta: visible };
          }
        }
        const reasoningDelta = (delta as unknown as { reasoning_content?: unknown } | undefined)?.reasoning_content;
        if (typeof reasoningDelta === 'string') reasoning += reasoningDelta;
        for (const toolDelta of delta?.tool_calls ?? []) {
          const slot = (calls[toolDelta.index] ??= { id: '', name: '', args: '' });
          if (toolDelta.id) slot.id = toolDelta.id;
          const name = toolDelta.function?.name;
          if (name && name !== slot.name) slot.name = slot.name ? slot.name + name : name;
          if (toolDelta.function?.arguments) slot.args += toolDelta.function.arguments;
        }
        if (choice.finish_reason) finish = choice.finish_reason;
      }

      const tail = thinkFilter.flush();
      if (tail) {
        text += tail;
        yield { type: 'text', delta: tail };
      }

      const toolCalls: LlmToolCall[] = calls
        .filter((c) => c && c.name)
        .map((c, i) => {
          const id = c.id || `call_${i}_${Math.random().toString(36).slice(2, 10)}`;
          try {
            return { id, name: c.name, input: c.args.trim() ? JSON.parse(c.args) : {} };
          } catch {
            return { id, name: c.name, input: {}, inputError: `参数不是有效的 JSON：${c.args.slice(0, 200)}` };
          }
        });
      const message: AssistantMessage = {
        role: 'assistant',
        content: text,
        ...(toolCalls.length ? { toolCalls } : {}),
        ...(reasoning ? { raw: { reasoning_content: reasoning }, rawFormat: 'openai' as const } : {}),
      };
      let stopReason: StopReason = 'other';
      if (toolCalls.length || finish === 'tool_calls') stopReason = 'tool_use';
      else if (finish === 'stop') stopReason = 'end';
      else if (finish === 'length') stopReason = 'max_tokens';
      else if (finish === 'content_filter') stopReason = 'refusal';
      else if (finish === null && text) stopReason = 'end';
      yield { type: 'done', message, stopReason, usage };
    } catch (error) {
      throw toOpenAiError(error);
    }
  }

  complete(request: Omit<LlmRequest, 'tools'>): Promise<LlmCompletion> {
    return collect(this.stream(request));
  }

  async listModels(): Promise<string[]> {
    try {
      const ids: string[] = [];
      for await (const model of this.client.models.list()) {
        ids.push(model.id);
        if (ids.length >= 500) break;
      }
      return ids.sort();
    } catch (error) {
      throw toOpenAiError(error);
    }
  }
}
