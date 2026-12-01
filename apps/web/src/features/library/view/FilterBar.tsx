import { X } from 'lucide-react';
import { kindLabel } from '@memory-catch/client';
import { useFacets, useLibraryFilters } from '../model/useLibrary';
import { Button, Select, Tag } from '../../../shared/ui';
import { useI18n } from '../../../shared/i18n';

export function FilterBar() {
  const { t, locale } = useI18n();
  const { data: facets } = useFacets();
  const { filters, setFilter, active, clear } = useLibraryFilters();
  if (!facets) return null;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Tag active={!filters.kind} onClick={() => setFilter({ kind: undefined })}>
        {t('library.filter.all')}
      </Tag>
      {facets.kinds.map(({ kind, count }) => (
        <Tag key={kind} active={filters.kind === kind} onClick={() => setFilter({ kind: filters.kind === kind ? undefined : kind })}>
          {kindLabel(kind, locale)} <span className="opacity-60">{count}</span>
        </Tag>
      ))}
      <div className="ml-auto flex flex-wrap items-center gap-2">
        {facets.tags.length > 0 && (
          <Select
            aria-label={t('library.filter.tag')}
            className="h-8 w-auto max-w-[160px] text-[13px]"
            value={filters.tag ?? ''}
            onChange={(e) => setFilter({ tag: e.target.value || undefined })}
          >
            <option value="">#{t('library.filter.tag')}</option>
            {facets.tags.map(({ tag, count }) => (
              <option key={tag} value={tag}>
                #{tag} ({count})
              </option>
            ))}
          </Select>
        )}
        {facets.domains.length > 0 && (
          <Select
            aria-label={t('library.filter.domain')}
            className="h-8 w-auto max-w-[180px] text-[13px]"
            value={filters.domain ?? ''}
            onChange={(e) => setFilter({ domain: e.target.value || undefined })}
          >
            <option value="">{t('library.filter.domain')}</option>
            {facets.domains.map(({ domain, count }) => (
              <option key={domain} value={domain}>
                {domain} ({count})
              </option>
            ))}
          </Select>
        )}
        <Tag active={filters.archived} onClick={() => setFilter({ archived: !filters.archived })}>
          {t('library.filter.archived')}
        </Tag>
        {active && (
          <Button variant="ghost" size="sm" icon={<X size={14} />} onClick={clear}>
            {t('library.clearFilters')}
          </Button>
        )}
      </div>
    </div>
  );
}
