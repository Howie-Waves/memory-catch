import type { ToolTraceEntry } from '@memory-catch/contract';
import { LlmError } from '../llm/errors';
import type { LlmClient, LlmMessage, LlmToolCall, LlmToolResult, LlmUsage } from '../llm/types';
import { errorMessage } from '../util/errors';
import { AGENT_TOOL_SPECS, type AgentTool, type ToolRuntime } from './tools';

export type AgentEvent =
  | { type: 'text_delta'; delta: string }
  | { type: 'narration'; text: string }
  | { type: 'tool_start'; id: string; name: string; label: string }
  | { type: 'tool_end'; id: string; ok: boolean; summary: string };

export interface AgentTurnOptions {
  llm: LlmClient;
  system: string;
  /** Full history including the new user message (append-only). */
  messages: LlmMessage[];
  tools: AgentTool[];
  runtime: ToolRuntime;
  onEvent: (event: AgentEvent) => void;
  signal?: AbortSignal;
  maxSteps?: number;
  maxTokens?: number;
}

export interface AgentTurnResult {
  text: string;
  /** Messages produced during this turn (assistant + tool results), to append to the stored history. */
  added: LlmMessage[];
  toolTrace: ToolTraceEntry[];
  usage: LlmUsage;
}

const MAX_TOOL_RESULT_CHARS = 16_000;
/** Tools that only look things up: text written right before them narrates the search, not the answer. */
const LOOKUP_TOOLS = new Set(['search_memories', 'search_history', 'list_memories', 'get_memory', 'find_related', 'list_sessions', 'get_library_overview']);
const STEP_LIMIT_NOTE = '（工具调用次数已达上限，请根据已有信息直接回答用户。）';

/**
 * Provider-neutral tool loop: stream → run requested tools → feed results back,
 * until the model answers without tools or the step limit is reached.
 */
export async function runAgentTurn(opts: AgentTurnOptions): Promise<AgentTurnResult> {
  const maxSteps = opts.maxSteps ?? 6;
  const toolsByName = new Map(opts.tools.map((tool) => [tool.name, tool]));
  const messages = [...opts.messages];
  const added: LlmMessage[] = [];
  const trace: ToolTraceEntry[] = [];
  const usage: LlmUsage = { inputTokens: 0, outputTokens: 0 };
  let text = '';

  const emitText = (delta: string) => {
    text += delta;
    opts.onEvent({ type: 'text_delta', delta });
  };

  for (let step = 0; step <= maxSteps; step++) {
    const finalStep = step === maxSteps;
    if (finalStep) {
      const note: LlmMessage = { role: 'user', content: STEP_LIMIT_NOTE };
      messages.push(note);
      added.push(note);
    }
    let stepText = '';
    let result: { message: Extract<LlmMessage, { role: 'assistant' }>; stopReason: string; usage?: LlmUsage } | undefined;
    for await (const event of opts.llm.stream({
      system: opts.system,
      messages,
      tools: AGENT_TOOL_SPECS.filter((spec) => toolsByName.has(spec.name)),
      maxTokens: opts.maxTokens ?? 4096,
      signal: opts.signal,
    })) {
      if (event.type === 'text') {
        if (!stepText && text && !text.endsWith('\n')) emitText('\n\n');
        stepText += event.delta;
        emitText(event.delta);
      } else {
        result = event;
      }
    }
    if (!result) throw new LlmError('unknown', '模型没有返回完整结果');
    if (result.usage) {
      usage.inputTokens += result.usage.inputTokens;
      usage.outputTokens += result.usage.outputTokens;
    }
    messages.push(result.message);
    added.push(result.message);
    if (result.stopReason === 'refusal') throw new LlmError('refusal');

    const calls = result.message.toolCalls ?? [];
    if (!calls.length || finalStep) break;
    if (result.stopReason === 'max_tokens') throw new LlmError('bad_request', '模型输出被截断，工具参数不完整');
    if (stepText.trim() && calls.every((call) => LOOKUP_TOOLS.has(call.name))) {
      // "找到了，我再看看细节：" belongs with the lookups, not in the answer
      text = text.slice(0, text.length - stepText.length).trimEnd();
      trace.push({ id: `note-${step}`, name: 'note', label: stepText.trim(), ok: true, summary: null });
      opts.onEvent({ type: 'narration', text: stepText });
    }

    const results = await Promise.all(calls.map((call) => executeTool(call, toolsByName, opts, trace)));
    const toolMessage: LlmMessage = { role: 'tool_results', results };
    messages.push(toolMessage);
    added.push(toolMessage);
  }

  // a turn that only narrated (e.g. it ran out of steps) still needs an answer to show
  if (!text.trim()) {
    const notes = trace.filter((entry) => entry.name === 'note');
    if (notes.length) {
      text = notes.map((note) => note.label).join('\n\n');
      trace.splice(0, trace.length, ...trace.filter((entry) => entry.name !== 'note'));
    }
  }
  return { text: text.trim(), added, toolTrace: trace, usage };
}

async function executeTool(
  call: LlmToolCall,
  tools: Map<string, AgentTool>,
  opts: AgentTurnOptions,
  trace: ToolTraceEntry[],
): Promise<LlmToolResult> {
  const fail = (message: string): LlmToolResult => ({
    toolCallId: call.id,
    name: call.name,
    content: JSON.stringify({ error: message }),
    isError: true,
  });
  const tool = tools.get(call.name);
  if (!tool) return fail(`unknown tool ${call.name}`);
  if (call.inputError) return fail(call.inputError);
  const parsed = tool.schema.safeParse(call.input ?? {});
  if (!parsed.success) return fail(`invalid input: ${parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`);

  const entry: ToolTraceEntry = { id: call.id, name: tool.name, label: tool.label(parsed.data), ok: null, summary: null };
  trace.push(entry);
  opts.onEvent({ type: 'tool_start', id: entry.id, name: entry.name, label: entry.label });
  try {
    const output = await tool.run(parsed.data, opts.runtime);
    entry.ok = !output.isError;
    entry.summary = output.summary;
    opts.onEvent({ type: 'tool_end', id: entry.id, ok: entry.ok, summary: output.summary });
    let content = JSON.stringify(output.content);
    if (content.length > MAX_TOOL_RESULT_CHARS) content = `${content.slice(0, MAX_TOOL_RESULT_CHARS)}…(truncated)`;
    return { toolCallId: call.id, name: call.name, content, ...(output.isError ? { isError: true } : {}) };
  } catch (error) {
    entry.ok = false;
    entry.summary = '出错了';
    opts.onEvent({ type: 'tool_end', id: entry.id, ok: false, summary: '出错了' });
    return fail(errorMessage(error));
  }
}
