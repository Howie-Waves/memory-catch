import type { ReactNode } from 'react';
import { cn } from '../lib/cn';

export interface TabOption<T extends string> {
  value: T;
  label: ReactNode;
}

/** Segmented control: one of a few choices, all visible. */
export function Tabs<T extends string>({ value, onChange, options, className, label }: { value: T; onChange: (value: T) => void; options: TabOption<T>[]; className?: string; label?: string }) {
  return (
    <div role="tablist" aria-label={label} className={cn('inline-flex rounded-md bg-surface-3/60 p-0.5', className)}>
      {options.map((option) => (
        <button
          key={option.value}
          role="tab"
          type="button"
          aria-selected={option.value === value}
          onClick={() => onChange(option.value)}
          className={cn(
            'inline-flex items-center gap-1.5 rounded-sm px-3 py-1 text-[13px] font-medium whitespace-nowrap transition-colors',
            option.value === value ? 'bg-surface text-text shadow-card' : 'text-muted hover:text-text',
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
