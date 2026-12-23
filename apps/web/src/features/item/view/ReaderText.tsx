import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, X } from 'lucide-react';
import { parseMarkdown, plainText, type Block } from '@memory-catch/client';
import type { ItemDetail } from '@memory-catch/contract';
import { Button, IconButton, Markdown } from '../../../shared/ui';
import { useT } from '../../../shared/i18n';
import { cn } from '../../../shared/lib/cn';

/** Longer texts are drawn in parts: thousands of paragraphs at once would make the page slow. */
const FIRST_BLOCKS = 400;

export interface Heading {
  id: string;
  level: number;
  text: string;
}

/** The saved text as a tree, and its headings. Text saved before 0.2 has no structure: every line is a paragraph. */
export function useReaderBlocks(item: Pick<ItemDetail, 'text' | 'textFormat'> | undefined) {
  const text = item?.text ?? '';
  const format = item?.textFormat;
  return useMemo(() => {
    const blocks: Block[] =
      format === 'markdown'
        ? parseMarkdown(text, { inline: 'plain' })
        : text
            .split(/\n+/)
            .filter((line) => line.trim())
            .map((line) => ({ type: 'paragraph', children: [{ type: 'text', text: line.trim() }] }));
    const ids = new Map<Block, string>();
    const headings: Heading[] = [];
    for (const block of blocks) {
      if (block.type !== 'heading') continue;
      const id = `section-${ids.size + 1}`;
      ids.set(block, id);
      headings.push({ id, level: block.level, text: plainText(block.children) });
    }
    return { blocks, ids, headings };
  }, [text, format]);
}

/** Jumps between the marked words. */
function Matches({ root, terms, onClose }: { root: React.RefObject<HTMLElement | null>; terms: string[]; onClose: () => void }) {
  const t = useT();
  const [count, setCount] = useState(0);
  const [at, setAt] = useState(-1);
  const marks = () => [...(root.current?.querySelectorAll('mark') ?? [])];
  useEffect(() => {
    setCount(marks().length);
    setAt(-1);
  }, [terms]);
  const go = (step: number) => {
    const list = marks();
    if (!list.length) return;
    list[at]?.classList.remove('ring-2', 'ring-ink');
    const next = (at + step + list.length) % list.length;
    list[next]!.classList.add('ring-2', 'ring-ink');
    list[next]!.scrollIntoView({ block: 'center', behavior: 'smooth' });
    setCount(list.length);
    setAt(next);
  };
  return (
    <div className="mc-rise sticky bottom-5 z-20 mx-auto flex w-max max-w-full items-center gap-1 rounded-full border border-border bg-surface py-1 pr-1.5 pl-4 text-[13px] shadow-pop">
      <span className="truncate">
        {count ? (
          <>
            {t('reader.matches', { n: count })} {at >= 0 && <span className="text-subtle tabular-nums">{t('reader.matchAt', { i: at + 1 })}</span>}
          </>
        ) : (
          t('reader.noMatches')
        )}
      </span>
      {count > 0 && (
        <>
          <IconButton size="sm" label={t('reader.previous')} onClick={() => go(-1)}>
            <ChevronUp size={16} />
          </IconButton>
          <IconButton size="sm" label={t('reader.next')} onClick={() => go(1)}>
            <ChevronDown size={16} />
          </IconButton>
        </>
      )}
      <IconButton size="sm" label={t('common.close')} onClick={onClose}>
        <X size={14} />
      </IconButton>
    </div>
  );
}

export function ReaderText({
  item,
  content,
  terms,
  onClearTerms,
  className,
  showAll,
  onShowAll,
}: {
  item: ItemDetail;
  content: ReturnType<typeof useReaderBlocks>;
  terms: string[];
  onClearTerms: () => void;
  className: string;
  showAll: boolean;
  onShowAll: () => void;
}) {
  const t = useT();
  const root = useRef<HTMLDivElement>(null);
  if (!item.text) return <p className="text-sm text-muted">{t('item.noText')}</p>;
  // whoever comes from a search wants to see every match, wherever it is
  const cut = !showAll && !terms.length && content.blocks.length > FIRST_BLOCKS;
  return (
    <>
      <div ref={root} className={cn('min-w-0', className)}>
        <Markdown blocks={cut ? content.blocks.slice(0, FIRST_BLOCKS) : content.blocks} terms={terms} headingIds={content.ids} copyLabel={t('common.copy')} />
      </div>
      {cut && (
        <Button className="self-center" onClick={onShowAll}>
          {t('reader.showRest')}
        </Button>
      )}
      {item.textTruncated && !cut && <p className="text-xs text-muted">{t('item.textTruncated')}</p>}
      {terms.length > 0 && <Matches root={root} terms={terms} onClose={onClearTerms} />}
    </>
  );
}

/** Table of contents; the section being read is marked. */
export function Contents({ headings, onJump }: { headings: Heading[]; onJump: (id: string) => void }) {
  const t = useT();
  const [current, setCurrent] = useState<string | null>(null);
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) if (entry.isIntersecting) setCurrent(entry.target.id);
      },
      { rootMargin: '0px 0px -75% 0px' },
    );
    for (const heading of headings) {
      const element = document.getElementById(heading.id);
      if (element) observer.observe(element);
    }
    return () => observer.disconnect();
  }, [headings]);
  const top = Math.min(...headings.map((heading) => heading.level));
  return (
    <nav aria-label={t('reader.contents')}>
      <h3 className="mb-1.5 text-xs font-semibold text-muted">{t('reader.contents')}</h3>
      <ol className="mc-scroll max-h-[38vh] overflow-y-auto border-l border-border text-[13px]">
        {headings.map((heading) => (
          <li key={heading.id}>
            <button
              type="button"
              onClick={() => onJump(heading.id)}
              title={heading.text}
              className={cn(
                '-ml-px block w-full truncate border-l-2 py-1 pr-2 text-left transition-colors',
                current === heading.id ? 'border-mark-line font-medium text-text' : 'border-transparent text-muted hover:text-text',
              )}
              style={{ paddingLeft: 12 + Math.min(2, heading.level - top) * 12 }}
            >
              {heading.text}
            </button>
          </li>
        ))}
      </ol>
    </nav>
  );
}
