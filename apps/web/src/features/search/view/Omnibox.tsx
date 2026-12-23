import { useId, useState, type KeyboardEvent } from 'react';
import { useNavigate } from 'react-router';
import { MessageCircle, Search } from 'lucide-react';
import { useQuickFind } from '../model/useQuickFind';
import { useOpenItems } from '../../open/model/useOpenItems';
import { itemPath } from '../../item/view/ItemRow';
import { Button, Kbd, Spinner, useToast } from '../../../shared/ui';
import { useT } from '../../../shared/i18n';
import { MOD_KEY, useHotkeys } from '../../../shared/lib/hotkeys';
import { QuickList, useFoundGroups, useQuickKeys, type QuickGroup } from './QuickList';

export const searchPath = (q: string) => `/search?q=${encodeURIComponent(q)}`;
export const askPath = (q: string) => `/chat?q=${encodeURIComponent(q)}`;

/** One box for both: results appear while typing, Enter shows all of them, ⌘/Ctrl+Enter asks the assistant. */
export function Omnibox({ autoFocus }: { autoFocus?: boolean }) {
  const t = useT();
  const toast = useToast();
  const navigate = useNavigate();
  const openItems = useOpenItems();
  const listId = useId();
  const [value, setValue] = useState('');
  const [open, setOpen] = useState(false);
  const query = value.trim();
  const found = useQuickFind(value);
  const pages = useFoundGroups(found, {
    item: (id, terms) => navigate(itemPath(id, terms)),
    history: (entry) => void openItems([{ url: entry.url }]).catch((e: Error) => toast.error(e.message)),
  });
  const search = () => query && navigate(searchPath(query));
  const ask = () => query && navigate(askPath(query));
  const groups: QuickGroup[] = query
    ? [
        ...pages,
        {
          entries: [
            { id: 'search', icon: <Search size={15} />, title: t('omnibox.all', { q: query }), hint: <Kbd>↵</Kbd>, run: search },
            { id: 'ask', icon: <MessageCircle size={15} />, title: t('omnibox.askQuery', { q: query }), hint: <Kbd>{MOD_KEY} ↵</Kbd>, run: ask },
          ],
        },
      ]
    : [];
  const keys = useQuickKeys(groups);
  const id = useId();
  useHotkeys({ '/': () => document.getElementById(id)?.focus() });

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape' && open) {
      e.stopPropagation();
      setOpen(false);
      return;
    }
    if (open && keys.onKey(e)) return;
    if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
    e.preventDefault();
    if (e.metaKey || e.ctrlKey) ask();
    else search();
  };

  const showing = open && groups.length > 0;
  return (
    <div className="relative w-full" onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setOpen(false)}>
      <div className="flex items-center gap-3 rounded-lg border border-border-strong bg-surface pr-2 pl-4 shadow-card transition-colors focus-within:border-ink">
        {found.busy ? <Spinner size={18} className="shrink-0 text-subtle" /> : <Search size={18} className="shrink-0 text-subtle" />}
        <input
          id={id}
          type="search"
          role="combobox"
          aria-expanded={showing}
          aria-controls={listId}
          aria-activedescendant={keys.current ? `quick-${keys.current}` : undefined}
          aria-label={t('omnibox.label')}
          autoFocus={autoFocus}
          autoComplete="off"
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={onKeyDown}
          placeholder={t('omnibox.placeholder')}
          className="h-13 min-w-0 flex-1 bg-transparent text-base text-text placeholder:text-subtle focus:outline-none"
        />
        <Button size="sm" icon={<MessageCircle size={14} />} onClick={ask} disabled={!query} title={`${MOD_KEY} ↵`}>
          {t('omnibox.ask')}
        </Button>
      </div>
      {showing && (
        <QuickList id={listId} groups={groups} current={keys.current} onHover={keys.setCurrent} className="mc-rise absolute inset-x-0 top-full z-40 mt-1.5 max-h-[min(60vh,480px)] rounded-lg border border-border bg-surface shadow-pop" />
      )}
    </div>
  );
}
