import { useState, type FormEvent, type KeyboardEvent } from 'react';
import { useNavigate } from 'react-router';
import { MessageCircle, Search } from 'lucide-react';
import { Button } from '../../../shared/ui';
import { useT } from '../../../shared/i18n';
import { cn } from '../../../shared/lib/cn';

/** One box for both: Enter searches, ⌘/Ctrl+Enter (or the button) asks the assistant. */
export function Omnibox({ initial = '', autoFocus, compact }: { initial?: string; autoFocus?: boolean; compact?: boolean }) {
  const t = useT();
  const navigate = useNavigate();
  const [value, setValue] = useState(initial);
  const query = value.trim();

  const search = (e?: FormEvent) => {
    e?.preventDefault();
    if (query) navigate(`/search?q=${encodeURIComponent(query)}`);
  };
  const ask = () => {
    if (query) navigate(`/chat?q=${encodeURIComponent(query)}`);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      ask();
    }
  };

  return (
    <form onSubmit={search} className="w-full">
      <div
        className={cn(
          'flex items-center gap-2 rounded-lg border border-border bg-surface pl-3.5 shadow-card transition-colors focus-within:border-accent',
          compact ? 'pr-1' : 'pr-1.5',
        )}
      >
        <Search size={compact ? 16 : 18} className="shrink-0 text-subtle" />
        <input
          type="search"
          aria-label={t('omnibox.placeholder')}
          autoFocus={autoFocus}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder={t('omnibox.placeholder')}
          className={cn('min-w-0 flex-1 bg-transparent text-text placeholder:text-subtle focus:outline-none', compact ? 'h-9 text-sm' : 'h-12 text-[15px]')}
        />
        <Button variant="subtle" size={compact ? 'sm' : 'md'} icon={<MessageCircle size={15} />} onClick={ask} disabled={!query}>
          {t('omnibox.ask')}
        </Button>
      </div>
      {!compact && <p className="mt-1.5 px-1 text-xs text-subtle">{t('omnibox.hint')}</p>}
    </form>
  );
}
