import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { Clock, FileType, Globe, MessageCircle, Search, SearchX, Tag, X } from 'lucide-react';
import type { SearchResponse } from '@memory-catch/contract';
import { useDebounced, useSearchResults } from '../model/useSearch';
import { itemPath, ItemRow } from '../../item/view/ItemRow';
import { useItemHandlers } from '../../item/view/useItemHandlers';
import { HistoryRow } from '../../history/view/HistoryRow';
import { useHistoryHandlers } from '../../history/view/useHistoryHandlers';
import { buttonClass, Chip, EmptyState, IconButton, SectionTitle, Skeleton, Spinner } from '../../../shared/ui';
import { useT } from '../../../shared/i18n';
import { useSurface } from '../../../shared/lib/surface';
import { useHotkeys } from '../../../shared/lib/hotkeys';
import { cn } from '../../../shared/lib/cn';
import { askPath } from './Omnibox';

const PART_ICONS = { time: Clock, kind: FileType, site: Globe, tag: Tag } as const;

/** What was read out of the words ("上周", "论文"), each piece with a way to take it back. */
function Understood({ q, result, literal, onSearch }: { q: string; result: SearchResponse; literal: boolean; onSearch: (q: string, literal?: boolean) => void }) {
  const t = useT();
  const { parts } = result.interpretation;
  if (literal) {
    return (
      <div className="flex flex-wrap items-center gap-2 text-[13px] text-muted">
        <Chip active onRemove={() => onSearch(q)} removeLabel={t('search.understandAgain')}>
          {t('search.literal')}
        </Chip>
      </div>
    );
  }
  if (!parts.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-2 text-[13px] text-muted">
      <span>{t('search.understood')}</span>
      {parts.map((part) => {
        const Icon = PART_ICONS[part.type];
        return (
          <Chip key={`${part.type}-${part.match}`} active={!result.relaxed} onRemove={() => onSearch(q.replace(part.match, ' ').replace(/\s+/g, ' ').trim() || q, !q.replace(part.match, '').trim())} removeLabel={t('search.dropPart', { part: part.label })}>
            <span className="inline-flex items-center gap-1">
              <Icon size={12} />
              {part.label}
            </span>
          </Chip>
        );
      })}
      <button type="button" className="mc-link" onClick={() => onSearch(q, true)}>
        {t('search.useLiteral')}
      </button>
    </div>
  );
}

export function SearchPage() {
  const t = useT();
  const navigate = useNavigate();
  const compact = useSurface() === 'sidepanel';
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const literal = params.get('literal') === '1';
  const results = useSearchResults(q, { literal });
  const handlers = useItemHandlers();
  const historyHandlers = useHistoryHandlers();
  const input = useRef<HTMLInputElement>(null);

  // the address holds the question; typing changes it a moment later, links and "back" change the text field
  const [text, setText] = useState(q);
  const written = useRef(q);
  const search = (next: string, asWritten = false) => {
    written.current = next;
    setText(next);
    setParams(next ? { q: next, ...(asWritten ? { literal: '1' } : {}) } : {}, { replace: true });
  };
  useEffect(() => {
    if (q === written.current) return;
    written.current = q;
    setText(q);
  }, [q]);
  const typed = useDebounced(text, 220);
  useEffect(() => {
    if (typed !== text || typed.trim() === written.current) return;
    written.current = typed.trim();
    setParams(typed.trim() ? { q: typed.trim() } : {}, { replace: true });
  }, [typed, text, setParams]);

  const data = q ? results.data : undefined;
  const hits = useMemo(() => data?.hits ?? [], [data]);
  const [at, setAt] = useState(-1);
  useEffect(() => setAt(-1), [hits]);
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      setAt((now) => Math.min(hits.length - 1, Math.max(-1, now + (e.key === 'ArrowDown' ? 1 : -1))));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if ((e.metaKey || e.ctrlKey) && text.trim()) navigate(askPath(text.trim()));
      else if (hits[at]) navigate(itemPath(hits[at]!.item.id, data?.terms));
      else if (text.trim() !== written.current) search(text.trim());
    }
  };
  useHotkeys({ '/': () => input.current?.focus() });

  return (
    <div className={cn('mx-auto flex w-full flex-col', compact ? 'gap-3 p-3' : 'max-w-4xl gap-5 px-6 py-8')}>
      <div className={cn('flex items-center gap-3 rounded-lg border border-border-strong bg-surface pr-1.5 shadow-card focus-within:border-ink', compact ? 'pl-3' : 'pl-4')}>
        {results.isFetching ? <Spinner size={17} className="shrink-0 text-subtle" /> : <Search size={17} className="shrink-0 text-subtle" />}
        <input
          ref={input}
          type="search"
          aria-label={t('omnibox.label')}
          autoFocus
          autoComplete="off"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder={t(compact ? 'omnibox.short' : 'omnibox.placeholder')}
          className={cn('min-w-0 flex-1 bg-transparent placeholder:text-subtle focus:outline-none [&::-webkit-search-cancel-button]:hidden', compact ? 'h-9 text-sm' : 'h-12 text-base')}
        />
        {text && (
          <IconButton
            size="sm"
            label={t('search.clear')}
            onClick={() => {
              search('');
              input.current?.focus();
            }}
          >
            <X size={15} />
          </IconButton>
        )}
      </div>

      {!q && !compact && <p className="px-1 text-[13px] text-muted">{t('search.tips')}</p>}
      {data && <Understood q={q} result={data} literal={literal} onSearch={search} />}
      {q && data && (
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-[13px] text-muted">
          <span>{hits.length ? t('search.results', { n: hits.length }) : t('search.noneSaved')}</span>
          <Link to={askPath(q)} className="mc-link inline-flex items-center gap-1.5">
            <MessageCircle size={14} />
            {t('search.askInstead')}
          </Link>
        </div>
      )}
      {(data?.relaxed || data?.loose) && hits.length > 0 && (
        <p className="rounded-md bg-surface-2 px-3 py-2 text-[13px] text-muted">{t(data.relaxed ? 'search.relaxed' : 'search.loose')}</p>
      )}
      {q && results.isLoading && <Skeleton className="h-40" />}
      {results.isError && <EmptyState compact title={t('chat.error')} body={results.error.message} />}

      {hits.length > 0 && (
        <div className={cn('-mx-3 transition-opacity', results.isPlaceholderData && 'opacity-60')}>
          {hits.map((hit, i) => (
            <ItemRow key={hit.item.id} item={hit.item} hit={hit} terms={data!.terms} handlers={handlers} current={i === at} />
          ))}
        </div>
      )}
      {data && data.history.length > 0 && (
        <section>
          <SectionTitle>{t('search.fromHistory')}</SectionTitle>
          <div className="-mx-3">
            {data.history.map((entry) => (
              <HistoryRow key={entry.id} entry={entry} handlers={historyHandlers} terms={data.terms} />
            ))}
          </div>
        </section>
      )}
      {data && !hits.length && !data.history.length && (
        <EmptyState
          compact={compact}
          icon={<SearchX size={34} strokeWidth={1.5} />}
          title={t('search.none')}
          body={t('search.noneHint')}
          action={
            <Link to={askPath(q)} className={buttonClass('primary')}>
              <MessageCircle size={15} />
              {t('search.askInstead')}
            </Link>
          }
        />
      )}
    </div>
  );
}
