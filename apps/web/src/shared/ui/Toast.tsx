import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { CheckCircle2, AlertTriangle, Info, X } from 'lucide-react';
import { cn } from '../lib/cn';

type ToastTone = 'info' | 'success' | 'error';
interface ToastAction {
  label: string;
  onClick: () => void;
}
interface ToastItem {
  id: number;
  tone: ToastTone;
  message: ReactNode;
  action?: ToastAction;
}

interface ToastApi {
  show: (message: ReactNode, tone?: ToastTone, action?: ToastAction) => void;
  success: (message: ReactNode, action?: ToastAction) => void;
  error: (message: ReactNode) => void;
}

const ToastContext = createContext<ToastApi | null>(null);
let nextId = 0;

const ICONS = { info: Info, success: CheckCircle2, error: AlertTriangle };

export function ToastProvider({ children, closeLabel }: { children: ReactNode; closeLabel: string }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const dismiss = useCallback((id: number) => setItems((list) => list.filter((t) => t.id !== id)), []);
  const show = useCallback(
    (message: ReactNode, tone: ToastTone = 'info', action?: ToastAction) => {
      const id = ++nextId;
      setItems((list) => [...list.slice(-3), { id, tone, message, action }]);
      setTimeout(() => dismiss(id), tone === 'error' || action ? 7000 : 3500);
    },
    [dismiss],
  );
  const api = useMemo<ToastApi>(() => ({ show, success: (m, action) => show(m, 'success', action), error: (m) => show(m, 'error') }), [show]);
  return (
    <ToastContext.Provider value={api}>
      {children}
      <div aria-live="polite" className="pointer-events-none fixed right-4 bottom-4 z-50 flex w-[min(92vw,360px)] flex-col gap-2">
        {items.map((item) => {
          const Icon = ICONS[item.tone];
          return (
            <div
              key={item.id}
              role="status"
              className="mc-rise pointer-events-auto flex items-start gap-2.5 rounded-md border border-border bg-surface px-3.5 py-2.5 text-sm shadow-pop"
            >
              <Icon size={16} className={cn('mt-0.5 shrink-0', item.tone === 'success' && 'text-success', item.tone === 'error' && 'text-danger', item.tone === 'info' && 'text-muted')} />
              <div className="min-w-0 flex-1 break-words">{item.message}</div>
              {item.action && (
                <button
                  type="button"
                  onClick={() => {
                    item.action!.onClick();
                    dismiss(item.id);
                  }}
                  className="mc-link shrink-0 font-medium"
                >
                  {item.action.label}
                </button>
              )}
              <button type="button" aria-label={closeLabel} onClick={() => dismiss(item.id)} className="mt-0.5 text-subtle hover:text-text">
                <X size={14} />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastApi {
  const value = useContext(ToastContext);
  if (!value) throw new Error('useToast must be used inside <ToastProvider>');
  return value;
}
