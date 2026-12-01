import { Fragment, type ReactNode } from 'react';
import { AlertTriangle, CircleDashed, Sparkles } from 'lucide-react';
import { kindLabel, overallState } from '@memory-catch/client';
import type { ItemKind, Processing } from '@memory-catch/contract';
import { Badge } from '../../../shared/ui';
import { useI18n, type MessageKey } from '../../../shared/i18n';

/** Text with highlighted character ranges (search snippets). */
export function Highlight({ text, ranges }: { text: string; ranges: [number, number][] }) {
  if (!ranges.length) return <>{text}</>;
  const parts: ReactNode[] = [];
  let last = 0;
  ranges.forEach(([start, end], i) => {
    if (start > last) parts.push(<Fragment key={`t${i}`}>{text.slice(last, start)}</Fragment>);
    parts.push(<mark key={`m${i}`}>{text.slice(start, end)}</mark>);
    last = end;
  });
  if (last < text.length) parts.push(<Fragment key="tail">{text.slice(last)}</Fragment>);
  return <>{parts}</>;
}

export function KindBadge({ kind }: { kind: ItemKind | null }) {
  const { locale } = useI18n();
  if (!kind) return null;
  return <Badge tone="neutral">{kindLabel(kind, locale)}</Badge>;
}

/** Shows nothing when the item is ready; otherwise what is going on in its pipeline. */
export function ProcessingBadge({ processing, origin = 'manual' }: { processing: Processing; origin?: 'manual' | 'auto' }) {
  const { t } = useI18n();
  const state = overallState(processing, origin);
  if (state === 'ready') return null;
  const detail = (['extract', 'enrich', 'embed'] as const)
    .map((stage) => `${t(`stage.${stage}` as MessageKey)}：${t(`stage.${processing[stage]}` as MessageKey)}`)
    .join('\n');
  const title = processing.error ? `${detail}\n\n${processing.error}` : detail;
  if (state === 'processing') {
    return (
      <Badge tone="accent" title={title}>
        <CircleDashed size={11} className="animate-spin" />
        {t('state.processing')}
      </Badge>
    );
  }
  if (state === 'needs_model') {
    return (
      <Badge tone="neutral" title={title}>
        <Sparkles size={11} />
        {t('state.needs_model')}
      </Badge>
    );
  }
  return (
    <Badge tone="warning" title={title}>
      <AlertTriangle size={11} />
      {t('state.failed')}
    </Badge>
  );
}
