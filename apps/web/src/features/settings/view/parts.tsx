import type { ReactNode } from 'react';
import { Card, Switch } from '../../../shared/ui';
import { cn } from '../../../shared/lib/cn';

/** Settings that belong together. */
export function Group({ title, description, children }: { title: ReactNode; description?: ReactNode; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <div>
        <h2 className="text-[15px] font-semibold">{title}</h2>
        {description && <p className="mt-0.5 max-w-xl text-[13px] text-muted">{description}</p>}
      </div>
      <Card className="divide-y divide-border">{children}</Card>
    </section>
  );
}

const Words = ({ label, hint }: { label: ReactNode; hint?: ReactNode }) => (
  <div className="min-w-0">
    <p className="text-sm font-medium">{label}</p>
    {hint && <div className="mt-0.5 max-w-lg text-[13px] text-muted">{hint}</div>}
  </div>
);

/** One setting: words at the start, its control at the end (or below, when it needs the room). */
export function Row({ label, hint, below, children }: { label?: ReactNode; hint?: ReactNode; below?: boolean; children?: ReactNode }) {
  return (
    <div className={cn('px-5 py-4', below ? 'flex flex-col gap-3' : 'flex flex-wrap items-center justify-between gap-x-6 gap-y-3')}>
      {label && <Words label={label} hint={hint} />}
      {children}
    </div>
  );
}

export function SwitchRow({ label, hint, checked, onChange, disabled }: { label: ReactNode; hint?: ReactNode; checked: boolean; onChange: (on: boolean) => void; disabled?: boolean }) {
  return (
    <div className="px-5 py-4">
      <Switch wide checked={checked} onChange={onChange} disabled={disabled} label={<Words label={label} hint={hint} />} />
    </div>
  );
}

export const Code = ({ children, className }: { children: ReactNode; className?: string }) => (
  <code className={cn('rounded-sm bg-surface-3/70 px-1.5 py-0.5 font-mono text-xs break-all', className)}>{children}</code>
);
