import type { ReactNode } from 'react';
import { X } from 'lucide-react';
import { IconButton } from '../../../shared/ui';
import { useT } from '../../../shared/i18n';

/** What to do with the selected entries; floats over the end of the list. */
export function SelectionBar({ count, onClear, children }: { count: number; onClear: () => void; children: ReactNode }) {
  const t = useT();
  if (!count) return null;
  return (
    <div role="toolbar" aria-label={t('selection.count', { n: count })} className="mc-rise sticky bottom-5 z-30 mx-auto flex w-max max-w-full flex-wrap items-center gap-1.5 rounded-lg border border-border bg-surface py-1.5 pr-1.5 pl-4 shadow-pop">
      <span className="mr-2 text-sm font-medium tabular-nums">{t('selection.count', { n: count })}</span>
      {children}
      <IconButton size="sm" label={t('selection.clear')} onClick={onClear}>
        <X size={15} />
      </IconButton>
    </div>
  );
}
