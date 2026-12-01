const BLOCK_TAGS = new Set([
  'ADDRESS',
  'ARTICLE',
  'ASIDE',
  'BLOCKQUOTE',
  'CAPTION',
  'DD',
  'DETAILS',
  'DIV',
  'DL',
  'DT',
  'FIGCAPTION',
  'FIGURE',
  'FOOTER',
  'FORM',
  'H1',
  'H2',
  'H3',
  'H4',
  'H5',
  'H6',
  'HEADER',
  'HR',
  'LI',
  'MAIN',
  'NAV',
  'OL',
  'P',
  'SECTION',
  'SUMMARY',
  'TABLE',
  'TBODY',
  'THEAD',
  'TR',
  'UL',
]);
const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'SVG', 'CANVAS', 'IFRAME', 'BUTTON', 'SELECT', 'INPUT', 'TEXTAREA']);

const TEXT_NODE = 3;
const ELEMENT_NODE = 1;

/**
 * Converts a DOM subtree to plain text that keeps paragraph structure
 * (blank line between blocks, "- " for list items, verbatim <pre>).
 */
export function htmlToText(root: Node): string {
  const out: string[] = [];
  // <pre> blocks are swapped for placeholders so whitespace normalisation keeps their indentation
  const preserved: string[] = [];
  const walk = (node: Node) => {
    if (node.nodeType === TEXT_NODE) {
      out.push((node.textContent ?? '').replace(/\s+/g, ' '));
      return;
    }
    if (node.nodeType !== ELEMENT_NODE) return;
    const el = node as Element;
    const tag = el.tagName.toUpperCase();
    if (SKIP_TAGS.has(tag)) return;
    if (el.getAttribute('hidden') !== null || el.getAttribute('aria-hidden') === 'true') return;
    if (tag === 'BR') {
      out.push('\n');
      return;
    }
    if (tag === 'PRE') {
      preserved.push((el.textContent ?? '').replace(/^\n+|\s+$/g, ''));
      out.push(`\n\n\u0000${preserved.length - 1}\u0000\n\n`);
      return;
    }
    if (tag === 'TD' || tag === 'TH') out.push(' ');
    const block = BLOCK_TAGS.has(tag);
    if (block) out.push(tag === 'LI' ? '\n- ' : '\n\n');
    for (const child of Array.from(el.childNodes)) walk(child);
    if (block) out.push('\n\n');
  };
  walk(root);
  return out
    .join('')
    .replace(/[ \t\u00a0]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .replace(/\u0000(\d+)\u0000/g, (_, index: string) => preserved[Number(index)] ?? '');
}
