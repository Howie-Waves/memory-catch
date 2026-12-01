import { stripThinking } from './think-filter';

/** Parses the balanced {…} object starting at `start`, or returns undefined. */
function parseObjectAt(text: string, start: number): unknown {
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) {
        try {
          return JSON.parse(text.slice(start, i + 1));
        } catch {
          return undefined;
        }
      }
    }
  }
  return undefined;
}

/**
 * Extracts the first JSON object from model output, tolerating <think> blocks,
 * ```json fences, prose around it and stray braces before it.
 * Throws when no parsable object is found.
 */
export function extractJson(raw: string): unknown {
  const text = stripThinking(raw);
  const fenced = [...text.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi)].map((m) => m[1] ?? '');
  for (const candidate of [...fenced, text]) {
    let from = 0;
    for (let attempt = 0; attempt < 30; attempt++) {
      const start = candidate.indexOf('{', from);
      if (start < 0) break;
      const value = parseObjectAt(candidate, start);
      if (value !== undefined && typeof value === 'object' && value !== null) return value;
      from = start + 1;
    }
  }
  throw new Error('模型输出中没有可解析的 JSON 对象');
}
