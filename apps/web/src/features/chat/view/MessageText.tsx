import { Fragment, type ReactNode } from 'react';
import { Link } from 'react-router';
import { splitCitations } from '@memory-catch/client';
import type { ItemSummary } from '@memory-catch/contract';

/** Inline markdown subset: **bold**, `code` and [#id] citation chips. React escapes everything else. */
function renderInline(text: string, citations: ItemSummary[], keyPrefix: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  splitCitations(text).forEach((part, i) => {
    if (part.type === 'citation') {
      const index = citations.findIndex((c) => c.id === part.id);
      if (index < 0) return; // never show references the server did not verify
      const item = citations[index]!;
      nodes.push(
        <Link
          key={`${keyPrefix}c${i}`}
          to={`/items/${item.id}`}
          title={item.title}
          className="mx-0.5 inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-accent-soft px-1 align-text-top text-[11px] font-semibold text-accent-text no-underline hover:bg-accent hover:text-accent-ink"
        >
          {index + 1}
        </Link>,
      );
      return;
    }
    const tokens = part.text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
    tokens.forEach((token, j) => {
      if (!token) return;
      const key = `${keyPrefix}t${i}-${j}`;
      if (token.startsWith('**') && token.endsWith('**')) nodes.push(<strong key={key}>{token.slice(2, -2)}</strong>);
      else if (token.startsWith('`') && token.endsWith('`')) nodes.push(<code key={key} className="rounded bg-surface-3 px-1 font-mono text-[12.5px]">{token.slice(1, -1)}</code>);
      else nodes.push(<Fragment key={key}>{token}</Fragment>);
    });
  });
  return nodes;
}

/** Block markdown subset: paragraphs, headings, bullet and numbered lists. */
export function MessageText({ text, citations, streaming }: { text: string; citations: ItemSummary[]; streaming?: boolean }) {
  const blocks = text.split(/\n{2,}/);
  return (
    <div className={`space-y-2.5 leading-relaxed ${streaming ? 'mc-caret' : ''}`}>
      {blocks.map((block, b) => {
        const lines = block.split('\n').filter((l) => l.trim() !== '');
        if (!lines.length) return null;
        if (lines.every((l) => /^\s*[-*•]\s+/.test(l))) {
          return (
            <ul key={b} className="list-disc space-y-1 pl-5">
              {lines.map((l, i) => (
                <li key={i}>{renderInline(l.replace(/^\s*[-*•]\s+/, ''), citations, `${b}-${i}`)}</li>
              ))}
            </ul>
          );
        }
        if (lines.every((l) => /^\s*\d+[.)、]\s*/.test(l))) {
          return (
            <ol key={b} className="list-decimal space-y-1 pl-5">
              {lines.map((l, i) => (
                <li key={i}>{renderInline(l.replace(/^\s*\d+[.)、]\s*/, ''), citations, `${b}-${i}`)}</li>
              ))}
            </ol>
          );
        }
        return (
          <p key={b} className="whitespace-pre-wrap">
            {lines.map((l, i) => {
              const heading = /^#{1,4}\s+/.test(l);
              const content = renderInline(l.replace(/^#{1,4}\s+/, ''), citations, `${b}-${i}`);
              return (
                <Fragment key={i}>
                  {i > 0 && '\n'}
                  {heading ? <strong>{content}</strong> : content}
                </Fragment>
              );
            })}
          </p>
        );
      })}
    </div>
  );
}
