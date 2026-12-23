import { useState, type KeyboardEvent } from 'react';
import { cn } from '../lib/cn';

export interface Bar {
  /** What the bar stands for, e.g. a day. */
  label: string;
  value: number;
  /** The value in words, e.g. "看过 8 页". */
  text: string;
}

/**
 * Amounts over time as small columns: the past in grey, the current one in ink. Hovering (or the arrow keys)
 * shows the exact value; screen readers get the same numbers as a table.
 */
export function Bars({ bars, label, height = 48, className }: { bars: Bar[]; label: string; height?: number; className?: string }) {
  const [active, setActive] = useState<number | null>(null);
  const max = Math.max(1, ...bars.map((bar) => bar.value));
  const shown = active === null ? undefined : bars[active];
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    setActive((at) => Math.min(bars.length - 1, Math.max(0, (at ?? bars.length) + (e.key === 'ArrowLeft' ? -1 : 1))));
  };
  return (
    <div className={cn('relative', className)}>
      <div
        role="img"
        aria-label={label}
        tabIndex={0}
        onKeyDown={onKeyDown}
        onBlur={() => setActive(null)}
        onPointerLeave={() => setActive(null)}
        className="flex items-end rounded-t-sm border-b border-border-strong"
        style={{ height }}
      >
        {bars.map((bar, i) => (
          <div key={i} className="flex h-full min-w-0 flex-1 items-end justify-center px-px" onPointerEnter={() => setActive(i)}>
            <div
              className={cn('w-full max-w-5 rounded-t-[3px] transition-opacity', i === bars.length - 1 ? 'bg-chart-now' : 'bg-chart', active !== null && active !== i && 'opacity-45')}
              style={{ height: bar.value ? `max(3px, ${(bar.value / max) * 100}%)` : 0 }}
            />
          </div>
        ))}
      </div>
      {shown && active !== null && (
        <div
          role="status"
          className="pointer-events-none absolute bottom-full z-30 mb-1.5 -translate-x-1/2 rounded-sm border border-border bg-surface px-2 py-1 text-xs whitespace-nowrap shadow-pop"
          style={{ left: `clamp(60px, ${((active + 0.5) / bars.length) * 100}%, calc(100% - 60px))` }}
        >
          <span className="font-semibold">{shown.text}</span> <span className="text-muted">{shown.label}</span>
        </div>
      )}
      <table className="sr-only">
        <caption>{label}</caption>
        <tbody>
          {bars.map((bar, i) => (
            <tr key={i}>
              <th scope="row">{bar.label}</th>
              <td>{bar.text}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
