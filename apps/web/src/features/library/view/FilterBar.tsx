import { X } from 'lucide-react';
import { kindLabel } from '@memory-catch/client';
import { ORIGINS, PERIODS, useFacets, type LibraryFilters, type Period } from '../model/useLibrary';
import { Button, Chip, Select } from '../../../shared/ui';
import { useI18n, type MessageKey } from '../../../shared/i18n';

/** A filter picked from a list; looks switched on while it has a value. */
function Pick({ label, value, onChange, options }: { label: string; value: string | undefined; onChange: (value: string | undefined) => void; options: { value: string; label: string }[] }) {
  return (
    <Select
      pill
      aria-label={label}
      value={value ?? ''}
      onChange={(e) => onChange(e.target.value || undefined)}
    >
      <option value="">{label}</option>
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </Select>
  );
}

export function FilterBar({ filters, setFilter, active, clear }: { filters: LibraryFilters; setFilter: (patch: Partial<LibraryFilters>) => void; active: boolean; clear: () => void }) {
  const { t, locale } = useI18n();
  const { data: facets } = useFacets();
  if (!facets) return <div className="h-7" />;
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <Pick
        label={t('library.filter.when')}
        value={filters.when}
        onChange={(when) => setFilter({ when: when as Period | undefined })}
        options={(Object.keys(PERIODS) as Period[]).map((value) => ({ value, label: t(`library.when.${value}` as MessageKey) }))}
      />
      <Pick
        label={t('library.filter.domain')}
        value={filters.domain}
        onChange={(domain) => setFilter({ domain })}
        options={facets.domains.map(({ domain, count }) => ({ value: domain, label: `${domain} (${count})` }))}
      />
      <Pick
        label={t('library.filter.tag')}
        value={filters.tag}
        onChange={(tag) => setFilter({ tag })}
        options={facets.tags.map(({ tag, count }) => ({ value: tag, label: `#${tag} (${count})` }))}
      />
      <Pick
        label={t('library.filter.origin')}
        value={filters.origin}
        onChange={(origin) => setFilter({ origin: origin as LibraryFilters['origin'] })}
        options={ORIGINS.map((value) => ({ value, label: t(`library.origin.${value}` as MessageKey) }))}
      />
      <span className="mx-1 h-4 w-px bg-border" />
      {facets.kinds.map(({ kind, count }) => (
        <Chip key={kind} active={filters.kind === kind} onClick={() => setFilter({ kind: filters.kind === kind ? undefined : kind })}>
          {kindLabel(kind, locale)} <span className="text-subtle tabular-nums">{count}</span>
        </Chip>
      ))}
      <Chip active={filters.archived} onClick={() => setFilter({ archived: !filters.archived })}>
        {t('item.archived')}
      </Chip>
      {active && (
        <Button variant="ghost" size="sm" icon={<X size={13} />} onClick={clear}>
          {t('library.clearFilters')}
        </Button>
      )}
    </div>
  );
}
