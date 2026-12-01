const OPEN = '<think>';
const CLOSE = '</think>';

/** Length of the longest prefix of `tag` that `text` ends with (a tag cut off by chunking). */
function partialTagSuffix(text: string, tag: string): number {
  for (let k = Math.min(tag.length - 1, text.length); k > 0; k--) {
    if (text.endsWith(tag.slice(0, k))) return k;
  }
  return 0;
}

/**
 * Hides `<think>…</think>` reasoning that some models (Qwen3, QwQ, DeepSeek-R1
 * distills, MiniMax …) write inline into their answer. Works on a stream: tags
 * may be split across chunks.
 */
export class ThinkFilter {
  private buffer = '';
  private inThink = false;
  private afterThink = false;

  push(chunk: string): string {
    this.buffer += chunk;
    let out = '';
    for (;;) {
      if (this.inThink) {
        const end = this.buffer.indexOf(CLOSE);
        if (end < 0) {
          this.buffer = this.buffer.slice(this.buffer.length - partialTagSuffix(this.buffer, CLOSE));
          break;
        }
        this.buffer = this.buffer.slice(end + CLOSE.length);
        this.inThink = false;
        this.afterThink = true;
        continue;
      }
      const start = this.buffer.indexOf(OPEN);
      if (start >= 0) {
        out += this.visible(this.buffer.slice(0, start));
        this.buffer = this.buffer.slice(start + OPEN.length);
        this.inThink = true;
        continue;
      }
      const keep = partialTagSuffix(this.buffer, OPEN);
      out += this.visible(this.buffer.slice(0, this.buffer.length - keep));
      this.buffer = this.buffer.slice(this.buffer.length - keep);
      break;
    }
    return out;
  }

  /** Call at the end of the stream; returns any text held back. */
  flush(): string {
    const rest = this.inThink ? '' : this.visible(this.buffer);
    this.buffer = '';
    return rest;
  }

  /** Drops the blank lines a model usually leaves right after its reasoning block. */
  private visible(text: string): string {
    if (!this.afterThink) return text;
    const trimmed = text.replace(/^\s+/, '');
    if (trimmed) this.afterThink = false;
    return trimmed;
  }
}

/** Non-streaming variant. */
export function stripThinking(text: string): string {
  const filter = new ThinkFilter();
  return filter.push(text) + filter.flush();
}
