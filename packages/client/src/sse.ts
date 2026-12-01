export interface SseMessage {
  event: string;
  data: string;
  id?: string;
}

function parseFrame(frame: string): SseMessage | null {
  let event = 'message';
  let id: string | undefined;
  const data: string[] = [];
  for (const line of frame.split('\n')) {
    if (!line || line.startsWith(':')) continue;
    const colon = line.indexOf(':');
    const field = colon < 0 ? line : line.slice(0, colon);
    let value = colon < 0 ? '' : line.slice(colon + 1);
    if (value.startsWith(' ')) value = value.slice(1);
    if (field === 'event') event = value;
    else if (field === 'data') data.push(value);
    else if (field === 'id') id = value;
  }
  if (!data.length) return null;
  return { event, data: data.join('\n'), ...(id !== undefined ? { id } : {}) };
}

/** Parses a text/event-stream body. Works in browsers, Node and extension service workers. */
export async function* parseSSE(stream: ReadableStream<Uint8Array>): AsyncGenerator<SseMessage> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true }).replace(/\r\n?/g, '\n');
      let index: number;
      while ((index = buffer.indexOf('\n\n')) >= 0) {
        const message = parseFrame(buffer.slice(0, index));
        buffer = buffer.slice(index + 2);
        if (message) yield message;
      }
    }
    const tail = parseFrame((buffer + decoder.decode()).trim());
    if (tail) yield tail;
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}
