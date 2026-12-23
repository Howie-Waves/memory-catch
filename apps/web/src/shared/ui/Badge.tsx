import type { ReactNode } from 'react';
import { X } from 'lucide-react';
import { cn } from '../lib/cn';

export type Tone = 'neutral' | 'mark' | 'success' | 'warning' | 'danger';

const TONES: Record<Tone, string> = {
  neutral: 'bg-surface-3/70 text-muted',
  mark: 'bg-mark-soft text-text',
  success: 'bg-success-soft text-success',
  warning: 'bg-warning-soft text-warning',
  danger: 'bg-danger-soft text-danger',
};

export function Badge({ tone = 'neutral', children, className, title }: { tone?: Tone; children: ReactNode; className?: string; title?: string }) {
  return (
    <span title={title} className={cn('inline-flex items-center gap-1 rounded-sm px-1.5 py-px text-xs font-medium whitespace-nowrap', TONES[tone], className)}>
      {children}
    </span>
  );
}

/** A small rounded label: a filter to switch on and off (onClick) and/or something that can be taken away (onRemove). */
export function Chip({
  children,
  onRemove,
  onClick,
  active,
  removeLabel = 'remove',
  className,
}: {
  children: ReactNode;
  onRemove?: () => void;
  onClick?: () => void;
  active?: boolean;
  removeLabel?: string;
  className?: string;
}) {
  const Comp = onClick ? 'button' : 'span';
  return (
    <span
      className={cn(
        'inline-flex max-w-full items-center rounded-full border text-[13px] transition-colors',
        active ? 'border-mark-line bg-mark-soft text-text' : 'border-border bg-surface text-muted',
        onClick && !active && 'hover:border-border-strong hover:text-text',
        className,
      )}
    >
      <Comp type={onClick ? 'button' : undefined} aria-pressed={onClick ? Boolean(active) : undefined} onClick={onClick} className="min-w-0 truncate rounded-full px-2.5 py-0.5">
        {children}
      </Comp>
      {onRemove && (
        <button type="button" aria-label={removeLabel} title={removeLabel} onClick={onRemove} className="-ml-1.5 rounded-full p-1 pr-2 text-subtle hover:text-danger">
          <X size={12} />
        </button>
      )}
    </span>
  );
}
