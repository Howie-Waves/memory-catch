import { Fragment, type ReactNode } from 'react';
import { splitTerms, type Block, type Inline } from '@memory-catch/client';
import { cn } from '../lib/cn';
import { CopyButton } from './CopyButton';

const HEADING_SIZE: Record<number, string> = { 1: 'text-[1.35em]', 2: 'text-[1.22em]', 3: 'text-[1.08em]' };

export interface MarkdownProps {
  blocks: Block[];
  /** Words to mark in the text. */
  terms?: string[];
  /** Draws a reference to a saved page ([#12]); left out when not given. */
  citation?: (id: number) => ReactNode;
  /** Ids for the headings, so that a table of contents can lead to them. */
  headingIds?: Map<Block, string>;
  /** Adds a copy button (with this name) to code blocks. */
  copyLabel?: string;
  className?: string;
}

/** A text with the given words marked. */
export function Marked({ text, terms }: { text: string; terms: string[] | undefined }) {
  if (!terms?.length) return text;
  return splitTerms(text, terms).map((part, i) => (part.hit ? <mark key={i}>{part.text}</mark> : <Fragment key={i}>{part.text}</Fragment>));
}

/**
 * Draws the tree made by parseMarkdown. Everything is plain React text: nothing from a page or a model ever runs
 * as HTML. Sizes are relative, so the surrounding text decides how large it all is.
 */
export function Markdown({ blocks, className, ...options }: MarkdownProps) {
  const { terms, citation, headingIds, copyLabel } = options;

  const inline = (nodes: Inline[]): ReactNode =>
    nodes.map((node, i) => {
      switch (node.type) {
        case 'text':
          return <Marked key={i} text={node.text} terms={terms} />;
        case 'strong':
          return <strong key={i}>{inline(node.children)}</strong>;
        case 'em':
          return <em key={i}>{inline(node.children)}</em>;
        case 'del':
          return <del key={i}>{inline(node.children)}</del>;
        case 'code':
          return (
            <code key={i} className="rounded-sm bg-surface-3/80 px-1 py-px font-mono text-[0.88em]">
              {node.text}
            </code>
          );
        case 'link':
          return (
            <a key={i} href={node.href} target="_blank" rel="noreferrer" className="mc-link">
              {inline(node.children)}
            </a>
          );
        case 'break':
          return <br key={i} />;
        case 'citation':
          return <Fragment key={i}>{citation?.(node.id)}</Fragment>;
      }
    });

  const draw = (node: Block): ReactNode => {
    switch (node.type) {
      case 'heading': {
        // the page around it uses h1 and h2
        const Tag = `h${Math.min(6, node.level + 2)}` as 'h3';
        return (
          <Tag id={headingIds?.get(node)} className={cn('scroll-mt-16 pt-[0.5em] leading-snug font-semibold', HEADING_SIZE[node.level])}>
            {inline(node.children)}
          </Tag>
        );
      }
      case 'paragraph':
        return <p className="break-words">{inline(node.children)}</p>;
      case 'list': {
        const items = node.items.map((item, i) => (
          <li key={i} className="break-words">
            {item.map((part, p) =>
              p === 0 && part.type === 'paragraph' ? (
                <Fragment key={p}>{inline(part.children)}</Fragment>
              ) : (
                <div key={p} className="mt-[0.3em]">
                  {draw(part)}
                </div>
              ),
            )}
          </li>
        ));
        return node.ordered ? (
          <ol start={node.start} className="list-decimal space-y-[0.3em] pl-[1.7em] marker:text-subtle">
            {items}
          </ol>
        ) : (
          <ul className="list-disc space-y-[0.3em] pl-[1.5em] marker:text-subtle">{items}</ul>
        );
      }
      case 'code':
        return (
          <div className="group/code relative">
            <pre className="mc-scroll overflow-x-auto rounded-md border border-border bg-surface-2 px-4 py-3 font-mono text-[0.84em] leading-relaxed">
              <code>
                <Marked text={node.text} terms={terms} />
              </code>
            </pre>
            {copyLabel && (
              <CopyButton text={node.text} label={copyLabel} className="absolute top-1.5 right-1.5 bg-surface-2 opacity-0 group-hover/code:opacity-100 focus-visible:opacity-100" />
            )}
          </div>
        );
      case 'quote':
        return <Markdown {...options} blocks={node.children} className="border-l-[3px] border-border-strong pl-[1em] text-muted" />;
      case 'table':
        return (
          <div className="mc-scroll overflow-x-auto">
            <table className="w-full text-left text-[0.92em]">
              <thead>
                <tr>
                  {node.head.map((cell, c) => (
                    <th key={c} className="border-b border-border-strong py-1.5 pr-5 font-semibold" style={{ textAlign: node.align[c] ?? undefined }}>
                      {inline(cell)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {node.rows.map((row, r) => (
                  <tr key={r}>
                    {row.map((cell, c) => (
                      <td key={c} className="border-b border-border py-1.5 pr-5 align-top" style={{ textAlign: node.align[c] ?? undefined }}>
                        {inline(cell)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      case 'rule':
        return <hr className="border-border-strong" />;
    }
  };

  return (
    <div className={cn('space-y-[0.8em]', className)}>
      {blocks.map((node, i) => (
        <Fragment key={i}>{draw(node)}</Fragment>
      ))}
    </div>
  );
}
