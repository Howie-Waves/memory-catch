import type { ReactNode } from 'react';
import { X } from 'lucide-react';
import { cn } from '../lib/cn';

export type Tone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger';

const TONES: Record<Tone, string> = {
  neutral: 'bg-surface-2 text-muted',
  accent: 'bg-accent-soft text-accent-text',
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

export function Tag({
  children,
  onRemove,
  onClick,
  active,
  removeLabel = 'remove',
}: {
  children: ReactNode;
  onRemove?: () => void;
  onClick?: () => void;
  active?: boolean;
  removeLabel?: string;
}) {
  const Comp = onClick ? 'button' : 'span';
  return (
    <span
      className={cn(
        'inline-flex items-center gap-0.5 rounded-full border text-xs transition-colors',
        active ? 'border-accent bg-accent-soft text-accent-text' : 'border-border bg-surface text-muted',
        onClick && 'hover:border-border-strong hover:text-text',
      )}
    >
      <Comp type={onClick ? 'button' : undefined} onClick={onClick} className="px-2 py-0.5">
        {children}
      </Comp>
      {onRemove && (
        <button type="button" aria-label={removeLabel} onClick={onRemove} className="-ml-1 rounded-full p-0.5 pr-1.5 hover:text-danger">
          <X size={12} />
        </button>
      )}
    </span>
  );
}
