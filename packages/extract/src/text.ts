/**
 * Turns part of a web page into light Markdown: headings, lists, quotes, tables and code keep their shape,
 * everything else becomes plain paragraphs. Emphasis and links are left out — only the words matter to
 * search and to the model, and a stray * in the text stays a stray *.
 */

const BLOCK_TAGS = new Set(
  (
    'ADDRESS ARTICLE ASIDE BLOCKQUOTE BODY CAPTION CENTER DD DETAILS DIV DL DT FIELDSET FIGCAPTION FIGURE FOOTER FORM H1 H2 H3 H4 H5 H6 ' +
    'HEADER HR HTML LI MAIN MENU NAV OL P PRE SECTION SUMMARY TABLE TBODY TD TFOOT TH THEAD TR UL'
  ).split(' '),
);
const SKIP_TAGS = new Set('SCRIPT STYLE NOSCRIPT TEMPLATE SVG CANVAS IFRAME BUTTON SELECT INPUT TEXTAREA VIDEO AUDIO OBJECT HEAD'.split(' '));

const TEXT_NODE = 3;
const ELEMENT_NODE = 1;
const MAX_LIST_DEPTH = 6;

/** Line numbers and "copy" buttons that sites put next to their code. */
const CODE_CHROME =
  /(^|[\s_-])(gutter|line-?numbers?(-rows)?|linenos?|linenodiv|pre-numbering|hljs-ln-n(umbers)?|blob-num|copy(-?(btn|button|code))?|code-?copy|toolbar)(\s|$)/i;
const LANGUAGE = /(?:^|\s)(?:lang(?:uage)?-|highlight-source-|brush:\s*)([a-z][\w+#.-]*)/i;
/** Hexo and friends: <figure class="highlight javascript">. */
const HIGHLIGHT_LANGUAGE = /(?:^|\s)highlight\s+([a-z][\w+#-]*)$/i;
const NO_LANGUAGE = new Set(['plain', 'plaintext', 'text', 'txt', 'none', 'undefined', 'auto', 'code']);

const tagOf = (el: Element): string => el.tagName.toUpperCase();
const classOf = (el: Element): string => el.getAttribute('class') ?? '';
const isElement = (node: Node): node is Element => node.nodeType === ELEMENT_NODE;
const isHidden = (el: Element): boolean => el.getAttribute('hidden') !== null || el.getAttribute('aria-hidden') === 'true';
const squash = (text: string): string => text.replace(/\s+/g, ' ').trim();

export function htmlToMarkdown(root: Node): string {
  return children(root, 0).join('\n\n').trim();
}

/** The blocks inside a node; text and inline elements between them form paragraphs. */
function children(node: Node, depth: number): string[] {
  const out: string[] = [];
  let inline = '';
  const flush = () => {
    const paragraph = tidy(inline);
    if (paragraph) out.push(paragraph);
    inline = '';
  };
  const walk = (parent: Node) => {
    for (const child of Array.from(parent.childNodes)) {
      if (child.nodeType === TEXT_NODE) {
        inline += (child.textContent ?? '').replace(/\s+/g, ' ');
        continue;
      }
      if (!isElement(child)) continue;
      const tag = tagOf(child);
      if (SKIP_TAGS.has(tag) || isHidden(child)) continue;
      if (tag === 'BR') inline += '\n';
      else if (tag === 'MATH') inline += ` ${formula(child)} `;
      else if (BLOCK_TAGS.has(tag)) {
        flush();
        out.push(...block(child, tag, depth));
      } else walk(child);
    }
  };
  walk(node);
  flush();
  return out;
}

function tidy(text: string): string {
  return text
    .replace(/[ \t\u00a0]+/g, ' ')
    .split('\n')
    .map((line) => line.trim())
    .join('\n')
    .replace(/\n{2,}/g, '\n\n')
    .trim();
}

function block(el: Element, tag: string, depth: number): string[] {
  switch (tag) {
    case 'H1':
    case 'H2':
    case 'H3':
    case 'H4':
    case 'H5':
    case 'H6': {
      // the "#" or "¶" that links to the heading itself is no part of it
      const text = squash(children(el, depth).join(' ')).replace(/^[#¶§]\s*|\s*[#¶§]+$/g, '');
      return text ? [`${'#'.repeat(Number(tag[1]))} ${text}`] : [];
    }
    case 'PRE':
      return code(el);
    case 'UL':
    case 'OL':
    case 'MENU':
      return list(el, tag === 'OL', depth);
    case 'BLOCKQUOTE': {
      const inner = children(el, depth).join('\n\n');
      if (!inner) return [];
      return [
        inner
          .split('\n')
          .map((line) => (line ? `> ${line}` : '>'))
          .join('\n'),
      ];
    }
    case 'TABLE':
      return table(el, depth);
    case 'TR': {
      // a table used for layout: short cells side by side, the others one after the other
      const cells = Array.from(el.childNodes)
        .filter(isElement)
        .map((cell) => children(cell, depth));
      const short = cells.every((blocks) => blocks.length <= 1 && !/\n|^(?:#|>|- |```)/.test(blocks[0] ?? ''));
      return short ? [cells.flat().join(' ')].filter(Boolean) : cells.flat();
    }
    case 'HR':
      return [];
    default:
      return children(el, depth);
  }
}

const indent = (text: string, width: number): string =>
  text
    .split('\n')
    .map((line) => (line ? ' '.repeat(width) + line : line))
    .join('\n');

function list(el: Element, ordered: boolean, depth: number): string[] {
  const items: string[] = [];
  let number = Number(el.getAttribute('start')) || 1;
  for (const item of Array.from(el.childNodes).filter(isElement)) {
    const tag = tagOf(item);
    if (SKIP_TAGS.has(tag) || isHidden(item)) continue;
    const blocks = tag === 'LI' ? children(item, depth + 1) : block(item, tag, depth + 1);
    if (!blocks.length) continue;
    if (tag !== 'LI' && items.length) {
      // a list right inside a list belongs to the item before it
      items[items.length - 1] += `\n${indent(blocks.join('\n'), ordered ? 3 : 2)}`;
      continue;
    }
    const marker = ordered ? `${number++}. ` : '- ';
    const body = blocks.reduce((text, next) => `${text}${/^(?:- |\d+\. )/.test(next) ? '\n' : '\n\n'}${next}`);
    items.push(marker + (depth < MAX_LIST_DEPTH ? indent(body, marker.length).trimStart() : squash(body)));
  }
  return items.length ? [items.join('\n')] : [];
}

function code(el: Element): string[] {
  const text = codeText(el)
    .replace(/^(?:[ \t]*\n)+/, '')
    .trimEnd();
  if (!text.trim()) return [];
  // code that contains a fence itself needs a longer one around it
  const longest = Math.max(2, ...(text.match(/`{3,}/g) ?? []).map((run) => run.length));
  const fence = '`'.repeat(longest + 1);
  return [`${fence}${language(el) ?? ''}\n${text}\n${fence}`];
}

/** Text of a code block, letter by letter. Many blogs end lines with <br> or wrap each in its own element. */
function codeText(root: Element): string {
  let out = '';
  const walk = (node: Node) => {
    for (const child of Array.from(node.childNodes)) {
      if (child.nodeType === TEXT_NODE) {
        out += (child.textContent ?? '')
          .replace(/\r\n?/g, '\n')
          .replace(/\u00a0/g, ' ')
          .replace(/\u200b|\ufeff/g, '');
        continue;
      }
      if (!isElement(child)) continue;
      const tag = tagOf(child);
      if (tag === 'BR') {
        out += '\n';
        continue;
      }
      if (SKIP_TAGS.has(tag) || CODE_CHROME.test(classOf(child))) continue;
      const ownLine = BLOCK_TAGS.has(tag);
      if (ownLine && out && !out.endsWith('\n')) out += '\n';
      walk(child);
      if (ownLine && !out.endsWith('\n')) out += '\n';
    }
  };
  walk(root);
  return out;
}

function language(pre: Element): string | null {
  let el: Element | null = pre.querySelector('code') ?? pre;
  for (let up = 0; el && up < 5; el = el.parentElement, up++) {
    const name = el.getAttribute('data-lang') ?? el.getAttribute('data-language') ?? LANGUAGE.exec(classOf(el))?.[1] ?? HIGHLIGHT_LANGUAGE.exec(classOf(el))?.[1];
    if (name) return NO_LANGUAGE.has(name.toLowerCase()) || !/^[\w+#.-]{1,20}$/.test(name) ? null : name.toLowerCase();
  }
  return null;
}

/** A real table (rows and columns of short texts) stays one; tables used for layout become paragraphs. */
function table(el: Element, depth: number): string[] {
  const rows = Array.from(el.querySelectorAll('tr'));
  const cells = rows.map((row) => Array.from(row.childNodes).filter((node): node is Element => isElement(node) && /^T[DH]$/.test(tagOf(node))));
  const columns = Math.max(0, ...cells.map((row) => row.length));
  const hasHeader = el.querySelector('th') !== null;
  const isData =
    rows.length >= 2 &&
    columns >= 2 &&
    columns <= 12 &&
    el.querySelector('table, pre, h1, h2, h3, ul, ol, blockquote') === null &&
    (hasHeader || cells.every((row) => row.length === columns)) &&
    cells.every((row) => row.every((cell) => (cell.textContent ?? '').length <= (hasHeader ? 400 : 120)));
  if (!isData) {
    // code laid out as a table: line numbers in one cell, the code in the next
    const columnsOfCode = Array.from(el.querySelectorAll('td')).filter((cell) => !CODE_CHROME.test(classOf(cell)));
    if (el.querySelector('pre') && columnsOfCode.length < el.querySelectorAll('td').length) return columnsOfCode.flatMap((cell) => children(cell, depth));
    return Array.from(el.childNodes)
      .filter(isElement)
      .flatMap((part) => block(part, tagOf(part), depth));
  }
  const text = cells.map((row) => Array.from({ length: columns }, (_, i) => (row[i] ? squash(children(row[i], depth).join(' ')).replace(/\|/g, '\\|') : '')));
  const line = (row: string[]) => `| ${row.join(' | ')} |`;
  const caption = el.querySelector('caption');
  return [...(caption ? children(caption, depth) : []), [line(text[0]!), line(text[0]!.map(() => '---')), ...text.slice(1).map(line)].join('\n')];
}

/** MathML drawn by KaTeX and the like carries the formula as it was typed. */
function formula(el: Element): string {
  const note = Array.from(el.querySelectorAll('annotation')).find((entry) => /tex/i.test(entry.getAttribute('encoding') ?? ''));
  const tex = note?.textContent?.trim();
  return tex ? `$${squash(tex)}$` : squash(el.textContent ?? '');
}
