import { useId, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { CalendarDays, FolderInput, History, Keyboard, Library, MessageCircle, Moon, Pause, Play, Plus, Search, Settings, Shapes, Sun } from 'lucide-react';
import { useBridge } from '../../../shared/bridge/BridgeProvider';
import { useConversations } from '../../chat/model/useConversations';
import { useOpenItems } from '../../open/model/useOpenItems';
import { useQuickFind } from '../../search/model/useQuickFind';
import { QuickList, useFoundGroups, useQuickKeys, type QuickEntry, type QuickGroup } from '../../search/view/QuickList';
import { askPath, searchPath } from '../../search/view/Omnibox';
import { itemPath } from '../../item/view/ItemRow';
import { useRecording } from '../../system/model/useSystem';
import { useTopics } from '../../topics/model/useTopics';
import { Dialog, Kbd, Spinner, useToast } from '../../../shared/ui';
import { useT, type MessageKey } from '../../../shared/i18n';
import { MOD_KEY } from '../../../shared/lib/hotkeys';
import { useTheme } from '../../../shared/lib/theme';

const contains = (text: string, query: string) => text.toLowerCase().includes(query.toLowerCase());

/** `words`: what it can also be found by, besides its title. */
type Command = QuickEntry & { title: string; words: string };

/** Everything the app can go to or do, as entries. */
function useCommands(onShortcuts: () => void): Command[] {
  const t = useT();
  const toast = useToast();
  const navigate = useNavigate();
  const { available } = useBridge();
  const { dark, setTheme } = useTheme();
  const recording = useRecording();
  const go = (id: string, to: string, icon: ReactNode, label: MessageKey, words = '') => ({ id: `go-${id}`, icon, title: t(label), words: `${id} ${words}`, run: () => navigate(to) });
  const paused = recording.state === 'paused';
  const onError = (e: Error) => toast.error(e.message);
  return [
    go('today', '/', <CalendarDays size={16} />, 'nav.today', 'home'),
    go('library', '/library', <Library size={16} />, 'nav.library'),
    go('topics', '/topics', <Shapes size={16} />, 'nav.topics'),
    go('history', '/history', <History size={16} />, 'nav.history'),
    ...(available ? [go('catch', '/capture', <FolderInput size={16} />, 'nav.capture', 'tabs')] : []),
    go('new chat', '/chat', <Plus size={16} />, 'nav.newChat', 'ask'),
    {
      id: 'theme',
      icon: dark ? <Sun size={16} /> : <Moon size={16} />,
      title: t(dark ? 'command.light' : 'command.dark'),
      words: `${t('settings.theme')} theme dark light`,
      run: () => setTheme(dark ? 'light' : 'dark'),
    },
    {
      id: 'pause',
      icon: paused ? <Play size={16} /> : <Pause size={16} />,
      title: t(paused ? 'recording.resume' : 'command.pause'),
      words: 'pause resume privacy',
      run: () => void (paused ? recording.resume().then(() => toast.success(t('recording.resumedToast')), onError) : recording.pauseUntil(new Date(Date.now() + 3_600_000)).then(() => toast.success(t('recording.pausedToast')), onError)),
    },
    { id: 'shortcuts', icon: <Keyboard size={16} />, title: t('shortcuts.title'), hint: <Kbd>?</Kbd>, words: 'keyboard shortcuts', run: onShortcuts },
    ...(['models', 'privacy', 'connections', 'search', 'appearance', 'data', 'about'] as const).map((section) => ({
      id: `settings-${section}`,
      icon: <Settings size={16} />,
      title: `${t('nav.settings')} · ${t(`settings.section.${section}`)}`,
      words: `settings ${section}`,
      run: () => navigate(`/settings/${section}`),
    })),
  ];
}

function Palette({ onClose, onShortcuts }: { onClose: () => void; onShortcuts: () => void }) {
  const t = useT();
  const toast = useToast();
  const navigate = useNavigate();
  const openItems = useOpenItems();
  const listId = useId();
  const [text, setText] = useState('');
  const query = text.trim();
  const found = useQuickFind(text);
  const conversations = useConversations().data?.conversations ?? [];
  const topics = useTopics().data?.topics ?? [];
  const commands = useCommands(onShortcuts);
  const pages = useFoundGroups(found, {
    item: (id, terms) => navigate(itemPath(id, terms)),
    history: (entry) => void openItems([{ url: entry.url }]).catch((e: Error) => toast.error(e.message)),
  });

  const matching: QuickGroup[] = query
    ? [
        { label: t('command.commands'), entries: commands.filter((command) => contains(`${command.title} ${command.words}`, query)).slice(0, 4) },
        ...pages,
        {
          label: t('nav.topics'),
          entries: topics
            .filter((topic) => contains(`${topic.name} ${topic.keywords.join(' ')}`, query))
            .slice(0, 3)
            .map((topic) => ({ id: `topic-${topic.id}`, icon: <Shapes size={16} />, title: topic.name, detail: t('library.pages', { n: topic.itemCount }), run: () => navigate(`/topics/${topic.id}`) })),
        },
        {
          label: t('nav.chat'),
          entries: conversations
            .filter((conversation) => contains(conversation.title, query))
            .slice(0, 3)
            .map((conversation) => ({ id: `chat-${conversation.id}`, icon: <MessageCircle size={16} />, title: conversation.title, run: () => navigate(`/chat/${conversation.id}`) })),
        },
        {
          entries: [
            { id: 'search', icon: <Search size={16} />, title: t('omnibox.all', { q: query }), run: () => navigate(searchPath(query)) },
            { id: 'ask', icon: <MessageCircle size={16} />, title: t('omnibox.askQuery', { q: query }), hint: <Kbd>{MOD_KEY} ↵</Kbd>, run: () => navigate(askPath(query)) },
          ],
        },
      ]
    : [{ entries: commands.filter((command) => !command.id.startsWith('settings-') || command.id === 'settings-models') }];
  // whatever is chosen, the palette is done
  const groups = matching.map((group) => ({ ...group, entries: group.entries.map((entry) => ({ ...entry, run: () => (onClose(), entry.run()) })) }));
  const keys = useQuickKeys(groups, { first: true });

  return (
    <div className="flex max-h-[min(70vh,560px)] flex-col">
      <div className="flex items-center gap-3 border-b border-border px-4">
        {found.busy ? <Spinner size={17} className="shrink-0 text-subtle" /> : <Search size={17} className="shrink-0 text-subtle" />}
        <input
          autoFocus
          role="combobox"
          aria-expanded
          aria-controls={listId}
          aria-activedescendant={keys.current ? `quick-${keys.current}` : undefined}
          aria-label={t('command.placeholder')}
          autoComplete="off"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            keys.setCurrent(null);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && query) {
              e.preventDefault();
              onClose();
              navigate(askPath(query));
            } else keys.onKey(e);
          }}
          placeholder={t('command.placeholder')}
          className="h-13 min-w-0 flex-1 bg-transparent text-base placeholder:text-subtle focus:outline-none"
        />
        <Kbd>Esc</Kbd>
      </div>
      <QuickList id={listId} groups={groups} current={keys.current} onHover={keys.setCurrent} />
    </div>
  );
}

/** ⌘K: jump anywhere, find anything, without the mouse. */
export function CommandPalette({ open, onClose, onShortcuts }: { open: boolean; onClose: () => void; onShortcuts: () => void }) {
  const t = useT();
  return (
    <Dialog open={open} onClose={onClose} title={t('command.placeholder')} bare wide>
      <Palette onClose={onClose} onShortcuts={onShortcuts} />
    </Dialog>
  );
}
