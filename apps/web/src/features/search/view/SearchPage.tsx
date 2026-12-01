import { Link, useSearchParams } from 'react-router';
import { MessageCircle, SearchX } from 'lucide-react';
import { useSearchResults } from '../model/useSearch';
import { ItemRow } from '../../item/view/ItemRow';
import { useItemRowHandlers } from '../../item/view/useItemRowHandlers';
import { Card, EmptyState, Skeleton } from '../../../shared/ui';
import { useT } from '../../../shared/i18n';
import { useSurface } from '../../../shared/lib/surface';
import { Omnibox } from './Omnibox';

export function SearchPage() {
  const t = useT();
  const surface = useSurface();
  const [params] = useSearchParams();
  const q = params.get('q') ?? '';
  const results = useSearchResults(q);
  const handlers = useItemRowHandlers();
  const compact = surface === 'sidepanel';

  return (
    <div className={compact ? 'flex flex-col gap-3 p-3' : 'mx-auto flex w-full max-w-4xl flex-col gap-5 px-6 py-8'}>
      <Omnibox key={q} initial={q} compact={compact} autoFocus={!q} />
      {q && (
        <div className="flex items-center justify-between gap-3 text-sm text-muted">
          <span>{results.data ? `${t('search.results', { n: results.data.hits.length })} · ${results.data.tookMs} ms` : t('common.loading')}</span>
          <Link to={`/chat?q=${encodeURIComponent(q)}`} className="inline-flex items-center gap-1.5 font-medium text-accent-text hover:underline">
            <MessageCircle size={15} />
            {t('search.askInstead', { q })}
          </Link>
        </div>
      )}
      {results.isLoading && <Skeleton className="h-40" />}
      {results.data && results.data.hits.length === 0 && <EmptyState icon={<SearchX size={36} strokeWidth={1.5} />} title={t('search.none')} />}
      {results.data && results.data.hits.length > 0 && (
        <Card className="p-1.5">
          {results.data.hits.map((hit) => (
            <ItemRow key={hit.item.id} item={hit.item} hit={hit} compact={false} {...handlers} />
          ))}
        </Card>
      )}
    </div>
  );
}
