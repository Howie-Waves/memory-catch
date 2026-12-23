import type { ReactNode } from 'react';
import { Link, NavLink } from 'react-router';
import { CalendarDays, FolderInput, History, Library, MessageCircle, Moon, PanelLeftClose, PanelLeftOpen, Plus, Search, Settings, Shapes, Sun } from 'lucide-react';
import { ConversationList } from '../../features/chat/view/ConversationList';
import { StatusLine } from '../../features/system/view/StatusLine';
import { useBridge } from '../../shared/bridge/BridgeProvider';
import { IconButton, Kbd } from '../../shared/ui';
import { useT, type MessageKey } from '../../shared/i18n';
import { cn } from '../../shared/lib/cn';
import { MOD_KEY } from '../../shared/lib/hotkeys';
import { useTheme } from '../../shared/lib/theme';

const PLACES: { to: string; icon: typeof Library; label: MessageKey; end?: boolean; needsExtension?: boolean }[] = [
  { to: '/', icon: CalendarDays, label: 'nav.today', end: true },
  { to: '/library', icon: Library, label: 'nav.library' },
  { to: '/topics', icon: Shapes, label: 'nav.topics' },
  { to: '/history', icon: History, label: 'nav.history' },
  { to: '/capture', icon: FolderInput, label: 'nav.capture', needsExtension: true },
  { to: '/chat', icon: MessageCircle, label: 'nav.chat' },
];

function Place({ to, icon, label, end, narrow, action }: { to: string; icon: ReactNode; label: string; end?: boolean; narrow: boolean; action?: ReactNode }) {
  return (
    <div className="relative flex items-center">
      <NavLink
        to={to}
        end={end}
        title={narrow ? label : undefined}
        className={({ isActive }) =>
          cn(
            'relative flex h-8 flex-1 items-center gap-2.5 rounded-md text-sm transition-colors',
            narrow ? 'justify-center' : 'px-2.5',
            isActive
              ? 'bg-surface-3/80 font-medium text-text before:absolute before:inset-y-2 before:left-0 before:w-[3px] before:rounded-full before:bg-mark-line'
              : 'text-muted hover:bg-surface-3/50 hover:text-text',
          )
        }
      >
        {icon}
        <span className={narrow ? 'sr-only' : 'truncate'}>{label}</span>
      </NavLink>
      {action && !narrow && <span className="absolute right-0.5">{action}</span>}
    </div>
  );
}

/** Where everything is. Folds into a row of icons on small windows, or when the user prefers it. */
export function Sidebar({ narrow, canFold, onFold, onSearch }: { narrow: boolean; canFold: boolean; onFold: () => void; onSearch: () => void }) {
  const t = useT();
  const { available } = useBridge();
  const { dark, setTheme } = useTheme();
  const fold = (
    <IconButton size="sm" label={t(narrow ? 'nav.unfold' : 'nav.fold')} onClick={onFold}>
      {narrow ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
    </IconButton>
  );
  return (
    <aside className={cn('sticky top-0 z-30 flex h-dvh shrink-0 flex-col border-r border-border bg-surface-2/60', narrow ? 'w-[60px]' : 'w-[232px]')}>
      <div className={cn('flex h-14 shrink-0 items-center', narrow ? 'justify-center' : 'gap-2.5 pr-2 pl-4')}>
        <Link to="/" aria-label={t('app.name')} className="flex min-w-0 items-center gap-2.5">
          <img src="/favicon.png" alt="" width={22} height={22} />
          {!narrow && <span className="truncate font-semibold tracking-tight">{t('app.name')}</span>}
        </Link>
        {!narrow && canFold && <span className="ml-auto">{fold}</span>}
      </div>

      <div className="px-2 pb-2">
        <button
          type="button"
          onClick={onSearch}
          title={`${t('command.placeholder')} (${MOD_KEY} K)`}
          className={cn(
            'flex h-8 w-full items-center gap-2.5 rounded-md border border-border-strong/70 bg-surface text-sm text-subtle transition-colors hover:border-border-strong hover:text-text',
            narrow ? 'justify-center' : 'px-2.5',
          )}
        >
          <Search size={15} className="shrink-0" />
          {!narrow && (
            <>
              <span className="flex-1 truncate text-left">{t('nav.jump')}</span>
              <Kbd>{MOD_KEY} K</Kbd>
            </>
          )}
        </button>
      </div>

      <nav aria-label={t('nav.label')} className="flex flex-col gap-px px-2">
        {PLACES.filter((place) => !place.needsExtension || available).map(({ to, icon: Icon, label, end }) => (
          <Place
            key={to}
            to={to}
            end={end}
            narrow={narrow}
            icon={<Icon size={16} className="shrink-0" />}
            label={t(label)}
            action={
              to === '/chat' && (
                <Link to="/chat" aria-label={t('nav.newChat')} title={t('nav.newChat')} className="flex h-7 w-7 items-center justify-center rounded-md text-muted hover:bg-surface-3 hover:text-text">
                  <Plus size={15} />
                </Link>
              )
            }
          />
        ))}
      </nav>

      <div className="mc-scroll mt-5 min-h-0 flex-1 overflow-y-auto px-2">{!narrow && <ConversationList />}</div>

      <footer className={cn('flex shrink-0 flex-col gap-1 border-t border-border p-2', narrow && 'items-center')}>
        <StatusLine narrow={narrow} />
        <div className={cn('flex items-center', narrow ? 'flex-col gap-1' : 'gap-0.5')}>
          <div className="min-w-0 flex-1">
            <Place to="/settings" icon={<Settings size={16} className={cn('shrink-0', narrow && 'mx-2')} />} label={t('nav.settings')} narrow={narrow} />
          </div>
          <IconButton size="sm" label={t(dark ? 'command.light' : 'command.dark')} onClick={() => setTheme(dark ? 'light' : 'dark')}>
            {dark ? <Sun size={16} /> : <Moon size={16} />}
          </IconButton>
          {narrow && canFold && fold}
        </div>
      </footer>
    </aside>
  );
}
