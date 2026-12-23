import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { ArrowUp, Square } from 'lucide-react';
import { IconButton } from '../../../shared/ui';
import { useT } from '../../../shared/i18n';

const MAX_HEIGHT = 200;

/** The text field at the end of a conversation: grows with the text, Enter sends. */
export function Composer({ streaming, placeholder, onSend, onStop, autoFocus }: { streaming: boolean; placeholder: string; onSend: (text: string) => void; onStop: () => void; autoFocus?: boolean }) {
  const t = useT();
  const [value, setValue] = useState('');
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    const height = el.scrollHeight;
    el.style.height = `${Math.min(height, MAX_HEIGHT)}px`;
    // rounding would otherwise leave a scrollbar on a single line
    el.style.overflowY = height > MAX_HEIGHT ? 'auto' : 'hidden';
  }, [value]);
  const submit = () => {
    if (!value.trim() || streaming) return;
    onSend(value);
    setValue('');
  };
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return;
    e.preventDefault();
    submit();
  };
  return (
    <div className="flex items-end gap-2 rounded-lg border border-border-strong bg-surface p-2 shadow-card transition-colors focus-within:border-ink">
      <textarea
        ref={ref}
        rows={1}
        autoFocus={autoFocus}
        value={value}
        maxLength={4000}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={onKeyDown}
        placeholder={placeholder}
        aria-label={placeholder}
        className="mc-scroll min-h-9 flex-1 resize-none bg-transparent px-2 py-1.5 text-[15px] leading-relaxed placeholder:text-subtle focus:outline-none"
      />
      {streaming ? (
        <IconButton label={t('chat.stop')} onClick={onStop} look="held">
          <Square size={13} fill="currentColor" />
        </IconButton>
      ) : (
        <IconButton label={t('chat.send')} onClick={submit} disabled={!value.trim()} look="ink">
          <ArrowUp size={18} />
        </IconButton>
      )}
    </div>
  );
}
