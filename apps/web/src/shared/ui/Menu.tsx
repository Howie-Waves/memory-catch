import { createContext, useCallback, useContext, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { cn } from '../lib/cn';

const CloseContext = createContext<() => void>(() => undefined);

/**
 * A button that opens a small box next to it: a list of commands (MenuItem children) or, with `panel`,
 * any controls. Closes on Esc, on a click elsewhere and when a command was chosen.
 */
export function Menu({
  label,
  trigger,
  triggerClassName,
  children,
  align = 'end',
  panel,
  className,
}: {
  label: string;
  trigger: ReactNode;
  triggerClassName?: string;
  children: ReactNode;
  align?: 'start' | 'end';
  panel?: boolean;
  className?: string;
}) {
  const [place, setPlace] = useState<'down' | 'up' | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const open = place !== null;

  const close = useCallback(() => {
    setPlace(null);
    button.current?.focus();
  }, []);
  useEffect(() => {
    if (!open) return;
    box.current?.querySelector<HTMLElement>('button:not([disabled]), a, input, select')?.focus();
    const onPointer = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setPlace(null);
    };
    document.addEventListener('pointerdown', onPointer, true);
    return () => document.removeEventListener('pointerdown', onPointer, true);
  }, [open]);

  const toggle = () => {
    if (open) return setPlace(null);
    const below = window.innerHeight - (button.current?.getBoundingClientRect().bottom ?? 0);
    setPlace(below < 280 ? 'up' : 'down');
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (!open) return;
    if (e.key === 'Escape') {
      e.stopPropagation();
      close();
    } else if (!panel && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault();
      const items = [...(box.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled])') ?? [])];
      const at = items.indexOf(document.activeElement as HTMLElement);
      items[(at + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus();
    }
  };

  return (
    <div ref={root} className="relative inline-flex" onKeyDown={onKeyDown}>
      <button
        ref={button}
        type="button"
        aria-haspopup={panel ? 'dialog' : 'menu'}
        aria-expanded={open}
        aria-label={label}
        title={label}
        onClick={toggle}
        className={
          triggerClassName ??
          cn('inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted transition-colors hover:bg-surface-3/70 hover:text-text', open && 'bg-surface-3/70 text-text')
        }
      >
        {trigger}
      </button>
      {open && (
        <div
          ref={box}
          role={panel ? 'dialog' : 'menu'}
          aria-label={label}
          className={cn(
            'mc-rise absolute z-40 min-w-44 rounded-md border border-border bg-surface shadow-pop',
            panel ? 'p-4' : 'p-1',
            place === 'up' ? 'bottom-full mb-1' : 'top-full mt-1',
            align === 'end' ? 'right-0' : 'left-0',
            className,
          )}
        >
          <CloseContext.Provider value={close}>{children}</CloseContext.Provider>
        </div>
      )}
    </div>
  );
}

export function MenuItem({ icon, children, onSelect, danger, disabled, hint }: { icon?: ReactNode; children: ReactNode; onSelect: () => void; danger?: boolean; disabled?: boolean; hint?: ReactNode }) {
  const close = useContext(CloseContext);
  return (
    <button
      type="button"
      role="menuitem"
      disabled={disabled}
      onClick={() => {
        close();
        onSelect();
      }}
      className={cn(
        'flex w-full items-center gap-2.5 rounded-sm px-2.5 py-1.5 text-left text-[13px] whitespace-nowrap transition-colors hover:bg-surface-2 focus-visible:bg-surface-2 focus-visible:outline-none disabled:opacity-45',
        danger ? 'text-danger' : 'text-text',
      )}
    >
      {icon && <span className={cn('shrink-0', !danger && 'text-muted')}>{icon}</span>}
      <span className="flex-1">{children}</span>
      {hint && <span className="text-xs text-subtle">{hint}</span>}
    </button>
  );
}

export const MenuSeparator = () => <div role="separator" className="my-1 h-px bg-border" />;
