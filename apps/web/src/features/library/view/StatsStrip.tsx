import { Loader2 } from 'lucide-react';
import { useStats } from '../../system/model/useSystem';
import { useT, type MessageKey } from '../../../shared/i18n';

/** The value the product delivers, in numbers: what it saved, freed and brought back. */
export function StatsStrip() {
  const t = useT();
  const { data } = useStats();
  if (!data || data.items.total === 0) return null;
  const tiles: [MessageKey, number][] = [
    ['stats.items', data.items.active],
    ['stats.week', data.capturedThisWeek],
    ['stats.closed', data.tabsClosed],
    ['stats.opens', data.opens],
  ];
  const working = data.jobs.queued + data.jobs.running;
  return (
    <div className="flex flex-wrap items-end gap-x-8 gap-y-3">
      {tiles.map(([label, value]) => (
        <div key={label}>
          <div className="text-xl font-semibold tabular-nums">{value.toLocaleString()}</div>
          <div className="text-xs text-muted">{t(label)}</div>
        </div>
      ))}
      {working > 0 && (
        <div className="ml-auto flex items-center gap-1.5 text-xs text-accent-text">
          <Loader2 size={13} className="animate-spin" />
          {t('status.processing', { n: working })}
        </div>
      )}
    </div>
  );
}
