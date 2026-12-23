/**
 * Markdown → a small tree any UI can render. No HTML ever comes out of it: text stays text, and links are only
 * kept when they lead to a web page or a mail address.
 */

export type Inline =
  | { type: 'text'; text: string }
  | { type: 'strong' | 'em' | 'del'; children: Inline[] }
  | { type: 'code'; text: string }
  | { type: 'link'; href: string; children: Inline[] }
  /** [#12]: a saved page. */
  | { type: 'citation'; id: number }
  | { type: 'break' };

export type CellAlign = 'left' | 'center' | 'right' | null;

export type Block =
  | { type: 'heading'; level: number; children: Inline[] }
  | { type: 'paragraph'; children: Inline[] }
  | { type: 'list'; ordered: boolean; start: number; items: Block[][] }
  | { type: 'code'; lang: string | null; text: string }
  | { type: 'quote'; children: Block[] }
  | { type: 'table'; align: CellAlign[]; head: Inline[][]; rows: Inline[][][] }
  | { type: 'rule' };

export interface MarkdownOptions {
  /**
   * 'plain': only the structure (headings, lists, code, quotes) means something, the text itself is taken as it is.
   * For the saved text of web pages, where a stray * or _ is just a character.
   */
  inline?: 'markdown' | 'plain';
}

const FENCE = /^ {0,3}(`{3,}|~{3,})\s*([\w+#.-]*)[^`]*$/;
const HEADING = /^ {0,3}(#{1,6})\s+(.*?)(?:\s+#+)?\s*$/;
const RULE = /^ {0,3}(?:(?:\*\s*){3,}|(?:-\s*){3,}|(?:_\s*){3,})$/;
const BULLET = /^( *)([-*+•])\s+(.*)$/;
const NUMBER = /^( *)(\d{1,9})[.)、]\s*(?=\S)(.*)$/;
const QUOTE = /^ {0,3}>\s?(.*)$/;
const TABLE_RULE = /^ {0,3}\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/;
const MAX_DEPTH = 6;
/** Longer paragraphs are taken as plain text: looking for emphasis in them costs more than it is worth. */
const MAX_INLINE = 20_000;

export function parseMarkdown(text: string, options: MarkdownOptions = {}): Block[] {
  const inline = options.inline === 'plain' ? parsePlain : parseInline;
  return blocks(text.replace(/\r\n?/g, '\n').replace(/\t/g, '    ').split('\n'), inline, 0);
}

type InlineParser = (text: string) => Inline[];

function listMarker(line: string): { indent: number; ordered: boolean; start: number; rest: string; width: number } | null {
  if (RULE.test(line)) return null;
  const bullet = BULLET.exec(line);
  if (bullet) return { indent: bullet[1]!.length, ordered: false, start: 1, rest: bullet[3]!, width: line.length - bullet[3]!.length };
  const number = NUMBER.exec(line);
  // "3.14 是圆周率" and "2026. " in running text are not lists
  if (number && !/^\s*\d+\.\d/.test(line)) return { indent: number[1]!.length, ordered: true, start: Number(number[2]), rest: number[3]!, width: line.length - number[3]!.length };
  return null;
}

function blocks(lines: string[], inline: InlineParser, depth: number): Block[] {
  const out: Block[] = [];
  let paragraph: string[] = [];
  const flush = () => {
    if (paragraph.length) out.push({ type: 'paragraph', children: inline(paragraph.map((line) => line.trim()).join('\n')) });
    paragraph = [];
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (!line.trim()) {
      flush();
      continue;
    }

    const fence = FENCE.exec(line);
    if (fence) {
      flush();
      const code: string[] = [];
      const indent = line.length - line.trimStart().length;
      const close = new RegExp(`^ {0,3}${fence[1]![0]}{${fence[1]!.length},}\\s*$`);
      // an answer that is still being written may not have closed its block yet
      for (i++; i < lines.length && !close.test(lines[i]!); i++) code.push(lines[i]!.slice(Math.min(indent, lines[i]!.length - lines[i]!.trimStart().length)));
      out.push({ type: 'code', lang: fence[2] || null, text: code.join('\n') });
      continue;
    }

    const heading = HEADING.exec(line);
    if (heading) {
      flush();
      out.push({ type: 'heading', level: heading[1]!.length, children: inline(heading[2]!) });
      continue;
    }
    if (RULE.test(line) && !paragraph.length) {
      out.push({ type: 'rule' });
      continue;
    }

    if (QUOTE.test(line) && depth < MAX_DEPTH) {
      flush();
      const inner: string[] = [];
      for (; i < lines.length && QUOTE.test(lines[i]!); i++) inner.push(QUOTE.exec(lines[i]!)![1]!);
      i--;
      out.push({ type: 'quote', children: blocks(inner, inline, depth + 1) });
      continue;
    }

    const marker = depth < MAX_DEPTH ? listMarker(line) : null;
    // a number in the middle of a paragraph only starts a list when it is the first one
    if (marker && (!paragraph.length || !marker.ordered || marker.start === 1)) {
      flush();
      const items: string[][] = [];
      let current: string[] = [];
      let width = marker.width;
      const start = i;
      for (; i < lines.length; i++) {
        const next = lines[i]!;
        const nextMarker = listMarker(next);
        if (nextMarker && nextMarker.indent < marker.indent + 2 && nextMarker.indent >= marker.indent - 1) {
          if (nextMarker.ordered !== marker.ordered) break;
          current = [nextMarker.rest];
          items.push(current);
          width = nextMarker.width;
          continue;
        }
        if (!next.trim()) {
          // a blank line ends the list unless it goes on afterwards
          const after = lines.slice(i + 1).find((l) => l.trim());
          const afterMarker = after === undefined ? null : listMarker(after);
          const goesOn = after !== undefined && (indentOf(after) >= Math.min(width, marker.indent + 2) || (afterMarker !== null && afterMarker.ordered === marker.ordered && afterMarker.indent >= marker.indent - 1));
          if (!goesOn) break;
          current.push('');
          continue;
        }
        const indent = indentOf(next);
        if (indent >= marker.indent + 2) current.push(next.slice(Math.min(indent, width)));
        else if (i > start && current.at(-1) !== '' && !HEADING.test(next) && !FENCE.test(next) && !QUOTE.test(next)) current.push(next.trimStart());
        else break;
      }
      i--;
      out.push({ type: 'list', ordered: marker.ordered, start: marker.start, items: items.map((item) => blocks(item, inline, depth + 1)) });
      continue;
    }

    if (line.includes('|') && i + 1 < lines.length && TABLE_RULE.test(lines[i + 1]!) && lines[i + 1]!.includes('-') && cells(line).length === cells(lines[i + 1]!).length && cells(line).length > 1) {
      flush();
      const head = cells(line);
      const align = cells(lines[i + 1]!).map((cell): CellAlign => (/^:-+:$/.test(cell) ? 'center' : cell.endsWith(':') ? 'right' : cell.startsWith(':') ? 'left' : null));
      const rows: string[][] = [];
      for (i += 2; i < lines.length && lines[i]!.trim() && lines[i]!.includes('|'); i++) rows.push(cells(lines[i]!));
      i--;
      out.push({ type: 'table', align, head: head.map(inline), rows: rows.map((row) => head.map((_, c) => inline(row[c] ?? ''))) });
      continue;
    }
    paragraph.push(line);
  }
  flush();
  return out;
}

const indentOf = (line: string) => line.length - line.trimStart().length;

/** The cells of a table row; "\|" is a character, not a border. */
function cells(line: string): string[] {
  const inner = line.trim().replace(/^\|/, '').replace(/(?<!\\)\|$/, '');
  return inner.split(/(?<!\\)\|/).map((cell) => cell.trim().replace(/\\\|/g, '|'));
}

/** Links that may be followed; anything else (javascript:, data:, a file) stays text. */
export function safeHref(href: string): string | null {
  try {
    const url = new URL(href);
    return ['http:', 'https:', 'mailto:'].includes(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}

const URL_END = '(?:[^\\s<>"\'`，。；：！？、）】》」』]*[^\\s<>"\'`，。；：！？、）】》」』.,;:!?)\\]])';
const TOKEN = new RegExp(
  [
    '\\\\([\\\\`*_{}\\[\\]()#+\\-.!~>|])', // 1: escaped character
    '(`+)(?!`)([\\s\\S]*?[^`])\\2(?!`)', // 2, 3: code
    '\\[#(\\d+)\\]', // 4: citation
    '\\[((?:[^\\[\\]\\\\]|\\\\.|\\[[^\\[\\]]*\\])+)\\]\\(\\s*<?((?:[^\\s<>()]|\\([^\\s<>()]*\\))+)>?(?:\\s+["\'][^"\']*["\'])?\\s*\\)', // 5, 6: link
    '(\\*\\*|__)(?=\\S)([\\s\\S]*?\\S)\\7', // 7, 8: strong
    '~~(?=\\S)([\\s\\S]*?\\S)~~', // 9: struck out
    '\\*(?=[^\\s*])([\\s\\S]*?[^\\s*])\\*(?!\\*)', // 10: emphasis
    '(?<![\\p{L}\\p{N}_])_(?=[^\\s_])([\\s\\S]*?[^\\s_])_(?![\\p{L}\\p{N}_])', // 11: emphasis
    `<?(https?:\\/\\/${URL_END})>?`, // 12: address
    '( {2,}|\\\\)?\\n', // 13: line break
  ].join('|'),
  'gu',
);

function parseInline(text: string): Inline[] {
  if (text.length > MAX_INLINE) return parsePlain(text);
  const out: Inline[] = [];
  let last = 0;
  for (const match of text.matchAll(TOKEN)) {
    push(out, text.slice(last, match.index));
    last = match.index + match[0].length;
    const [whole, escaped, , code, citation, label, target, , strong, del, em, em2, address] = match;
    if (escaped !== undefined) push(out, escaped);
    else if (code !== undefined) out.push({ type: 'code', text: code.replace(/^ (?=.*\S)([\s\S]*) $/, '$1') });
    else if (citation !== undefined) out.push({ type: 'citation', id: Number(citation) });
    else if (label !== undefined) {
      const href = safeHref(target!);
      if (href) out.push({ type: 'link', href, children: parseInline(label) });
      else out.push(...parseInline(label));
    } else if (strong !== undefined) out.push({ type: 'strong', children: parseInline(strong) });
    else if (del !== undefined) out.push({ type: 'del', children: parseInline(del) });
    else if (em !== undefined || em2 !== undefined) out.push({ type: 'em', children: parseInline((em ?? em2)!) });
    else if (address !== undefined) {
      const href = safeHref(address);
      if (href) out.push({ type: 'link', href, children: [{ type: 'text', text: address }] });
      else push(out, whole);
    } else out.push({ type: 'break' });
  }
  push(out, text.slice(last));
  return out;
}

const PLAIN_TOKEN = new RegExp(`(https?:\\/\\/${URL_END})|\\n`, 'g');

function parsePlain(text: string): Inline[] {
  const out: Inline[] = [];
  let last = 0;
  for (const match of text.matchAll(PLAIN_TOKEN)) {
    push(out, text.slice(last, match.index));
    last = match.index + match[0].length;
    const href = match[1] ? safeHref(match[1]) : null;
    if (href) out.push({ type: 'link', href, children: [{ type: 'text', text: match[1]! }] });
    else if (match[1]) push(out, match[1]);
    else out.push({ type: 'break' });
  }
  push(out, text.slice(last));
  return out;
}

function push(out: Inline[], text: string): void {
  if (!text) return;
  const last = out.at(-1);
  if (last?.type === 'text') last.text += text;
  else out.push({ type: 'text', text });
}

/** The text without any formatting, e.g. for a preview or the clipboard. */
export function plainText(nodes: (Block | Inline)[]): string {
  return nodes
    .map((node): string => {
      switch (node.type) {
        case 'text':
        case 'code':
          return node.text;
        case 'break':
          return '\n';
        case 'citation':
        case 'rule':
          return '';
        case 'list':
          return node.items.map((item, i) => `${node.ordered ? `${node.start + i}. ` : '- '}${plainText(item)}`).join('\n');
        case 'table':
          return [node.head, ...node.rows].map((row) => row.map(plainText).join(' | ')).join('\n');
        case 'heading':
        case 'paragraph':
        case 'quote':
          return plainText(node.children);
        default:
          return plainText(node.children);
      }
    })
    .join(nodes.some((node) => ['paragraph', 'heading', 'list', 'quote', 'table'].includes(node.type) || (node.type === 'code' && nodes.length > 1 && node.text.includes('\n'))) ? '\n\n' : '')
    .trim();
}
