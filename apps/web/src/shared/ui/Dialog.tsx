import { createContext, useCallback, useContext, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { cn } from '../lib/cn';
import { Button, IconButton } from './Button';
import { Input } from './Field';

/** Accessible modal built on the native <dialog> element (focus trap and Esc for free). */
export function Dialog({
  open,
  onClose,
  title,
  children,
  footer,
  closeLabel = 'close',
  wide,
  bare,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  closeLabel?: string;
  wide?: boolean;
  /** No title bar and padding, near the top of the window: the content brings its own (command palette). `title` is then only read out. */
  bare?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal?.();
    if (!open && dialog.open) dialog.close?.();
  }, [open]);
  return (
    <dialog
      ref={ref}
      aria-label={typeof title === 'string' ? title : undefined}
      onClose={onClose}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onMouseDown={(e) => {
        // the backdrop belongs to the dialog element itself
        if (e.target === ref.current) onClose();
      }}
      className={cn(
        'overflow-hidden rounded-lg border border-border bg-surface p-0 text-text shadow-pop backdrop:bg-black/35',
        bare ? 'mx-auto mt-[12vh] mb-auto' : 'm-auto',
        wide ? 'w-[min(92vw,640px)]' : 'w-[min(92vw,480px)]',
      )}
    >
      {open &&
        (bare ? (
          children
        ) : (
          <div className="flex flex-col">
            <div className="flex items-center justify-between py-3 pr-3 pl-5">
              <h2 className="text-base font-semibold">{title}</h2>
              <IconButton label={closeLabel} size="sm" onClick={onClose}>
                <X size={16} />
              </IconButton>
            </div>
            <div className="px-5 pb-4 text-sm">{children}</div>
            {footer && <div className="flex justify-end gap-2 border-t border-border px-5 py-3">{footer}</div>}
          </div>
        ))}
    </dialog>
  );
}

// ---- asking the user ------------------------------------------------------------------------

interface ConfirmOptions {
  title: string;
  body?: ReactNode;
  action: string;
  danger?: boolean;
  /** The user has to type this word first (for things that cannot be undone). */
  typeToConfirm?: string;
}
interface AskOptions {
  title: string;
  action: string;
  initial?: string;
  placeholder?: string;
  maxLength?: number;
}
type Question =
  | { kind: 'confirm'; options: ConfirmOptions; answer: (ok: boolean) => void }
  | { kind: 'ask'; options: AskOptions; answer: (text: string | null) => void };

interface AskApi {
  /** Resolves true when the user agreed. */
  confirm: (options: ConfirmOptions) => Promise<boolean>;
  /** Asks for one line of text; null when cancelled. */
  ask: (options: AskOptions) => Promise<string | null>;
}

const AskContext = createContext<AskApi | null>(null);

function QuestionDialog({ question, cancelLabel, closeLabel, onDone }: { question: Question; cancelLabel: string; closeLabel: string; onDone: () => void }) {
  const [text, setText] = useState(question.kind === 'ask' ? (question.options.initial ?? '') : '');
  const cancel = () => {
    if (question.kind === 'confirm') question.answer(false);
    else question.answer(null);
    onDone();
  };
  const required = question.kind === 'confirm' ? question.options.typeToConfirm : undefined;
  const ready = question.kind === 'ask' ? text.trim().length > 0 : required === undefined || text.trim() === required;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!ready) return;
    if (question.kind === 'confirm') question.answer(true);
    else question.answer(text.trim());
    onDone();
  };
  return (
    <Dialog open onClose={cancel} title={question.options.title} closeLabel={closeLabel}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        {question.kind === 'confirm' && question.options.body && <div className="text-muted">{question.options.body}</div>}
        {(question.kind === 'ask' || required !== undefined) && (
          <Input
            autoFocus
            value={text}
            onChange={(e) => setText(e.target.value)}
            aria-label={required ?? question.options.title}
            placeholder={question.kind === 'ask' ? question.options.placeholder : required}
            maxLength={question.kind === 'ask' ? question.options.maxLength : undefined}
          />
        )}
        <div className="flex justify-end gap-2">
          <Button onClick={cancel}>{cancelLabel}</Button>
          <Button
            type="submit"
            variant={question.kind === 'confirm' && question.options.danger ? 'danger' : 'primary'}
            disabled={!ready}
            autoFocus={question.kind === 'confirm' && required === undefined}
          >
            {question.options.action}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

/** Questions to the user in the app's own style, instead of window.confirm and window.prompt. */
export function AskProvider({ children, cancelLabel, closeLabel }: { children: ReactNode; cancelLabel: string; closeLabel: string }) {
  const [question, setQuestion] = useState<Question | null>(null);
  const confirm = useCallback((options: ConfirmOptions) => new Promise<boolean>((answer) => setQuestion({ kind: 'confirm', options, answer })), []);
  const ask = useCallback((options: AskOptions) => new Promise<string | null>((answer) => setQuestion({ kind: 'ask', options, answer })), []);
  const [api] = useState<AskApi>(() => ({ confirm, ask }));
  return (
    <AskContext.Provider value={api}>
      {children}
      {question && <QuestionDialog question={question} cancelLabel={cancelLabel} closeLabel={closeLabel} onDone={() => setQuestion(null)} />}
    </AskContext.Provider>
  );
}

export function useAsk(): AskApi {
  const value = useContext(AskContext);
  if (!value) throw new Error('useAsk must be used inside <AskProvider>');
  return value;
}
