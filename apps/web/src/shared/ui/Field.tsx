import { forwardRef, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { cn } from '../lib/cn';

const CONTROL =
  'border transition-colors placeholder:text-subtle hover:border-border-strong focus:border-ink focus:outline-none disabled:opacity-60';
const BOX = `${CONTROL} rounded-md border-border-strong/70 bg-surface px-3 text-sm text-text`;

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input({ className, ...rest }, ref) {
  return <input ref={ref} className={cn(BOX, 'h-9 w-full', className)} {...rest} />;
});

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(function Textarea(
  { className, ...rest },
  ref,
) {
  return <textarea ref={ref} className={cn(BOX, 'w-full py-2 leading-relaxed', className)} {...rest} />;
});

export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  /** A small rounded one for a row of filters, only as wide as the choice shown. */
  pill?: boolean;
}

export const Select = forwardRef<HTMLSelectElement, SelectProps>(function Select({ className, pill, ...rest }, ref) {
  const look = pill
    ? cn('h-7 max-w-[190px] rounded-full pr-7 pl-3 text-[13px] [field-sizing:content]', rest.value ? 'border-mark-line bg-mark-soft text-text' : 'border-border bg-surface text-muted')
    : 'h-9 rounded-md border-border-strong/70 bg-surface pr-9 pl-3 text-sm text-text';
  return <select ref={ref} className={cn('mc-select', CONTROL, look, className)} {...rest} />;
});

export function Field({ label, hint, children, className }: { label: ReactNode; hint?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <label className={cn('flex flex-col gap-1.5', className)}>
      <span className="text-[13px] font-medium text-text">{label}</span>
      {children}
      {hint && <span className="text-xs text-muted">{hint}</span>}
    </label>
  );
}

export function Switch({
  checked,
  onChange,
  label,
  disabled,
  wide,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: ReactNode;
  disabled?: boolean;
  /** Takes the whole row: the words at its start, the switch at its end. */
  wide?: boolean;
}) {
  return (
    <label
      className={cn(
        'cursor-pointer items-center text-sm select-none',
        wide ? 'flex flex-row-reverse justify-between gap-6' : 'inline-flex gap-2.5',
        disabled && 'cursor-not-allowed opacity-60',
      )}
    >
      <span className="relative inline-flex shrink-0">
        <input
          type="checkbox"
          role="switch"
          className="peer sr-only"
          checked={checked}
          disabled={disabled}
          onChange={(e) => onChange(e.target.checked)}
        />
        <span className="h-5 w-9 rounded-full bg-border-strong transition-colors peer-checked:bg-ink peer-focus-visible:ring-2 peer-focus-visible:ring-ink peer-focus-visible:ring-offset-2" />
        <span className="absolute top-0.5 left-0.5 h-4 w-4 rounded-full bg-surface shadow transition-transform peer-checked:translate-x-4" />
      </span>
      {label}
    </label>
  );
}

export function Checkbox({ checked, onChange, label, ariaLabel }: { checked: boolean; onChange: (checked: boolean) => void; label?: ReactNode; ariaLabel?: string }) {
  return (
    <label className="inline-flex max-w-full cursor-pointer items-center gap-2 text-sm select-none">
      <input type="checkbox" aria-label={ariaLabel} className="h-4 w-4 shrink-0 accent-[var(--mc-ink)]" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}
