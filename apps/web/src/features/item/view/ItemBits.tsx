import { Fragment, type ReactNode } from 'react';
import { AlertTriangle, CircleDashed, Sparkles } from 'lucide-react';
import { overallState } from '@memory-catch/client';
import type { ItemSummary } from '@memory-catch/contract';
import { Badge } from '../../../shared/ui';
import { useT, type MessageKey } from '../../../shared/i18n';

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

/** Shows nothing when the page is ready; otherwise what is still going on, or missing. */
export function ProcessingBadge({ item }: { item: Pick<ItemSummary, 'processing' | 'origin'> }) {
  const t = useT();
  const { processing } = item;
  const state = overallState(processing, item.origin);
  if (state === 'ready') return null;
  const detail = (['extract', 'enrich', 'embed'] as const)
    .map((stage) => `${t(`stage.${stage}` as MessageKey)}：${t(`stage.${processing[stage]}` as MessageKey)}`)
    .join('\n');
  const title = processing.error ? `${detail}\n\n${processing.error}` : detail;
  const Icon = state === 'processing' ? CircleDashed : state === 'needs_model' ? Sparkles : AlertTriangle;
  return (
    <Badge tone={state === 'failed' ? 'warning' : 'neutral'} title={title}>
      <Icon size={11} className={state === 'processing' ? 'animate-spin' : undefined} />
      {t(`state.${state}` as MessageKey)}
    </Badge>
  );
}
