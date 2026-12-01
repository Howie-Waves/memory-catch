import type { ReactNode } from 'react';
import { NavLink, Outlet, useMatch, useNavigate } from 'react-router';
import { FolderInput, Library, MessageCircle, Plus, Settings, WifiOff } from 'lucide-react';
import { ConversationList } from '../../features/chat/view/ConversationList';
import { StatusPanel } from '../../features/system/view/StatusPanel';
import { ExtensionBanner } from '../../features/system/view/ExtensionBanner';
import { useServerConnected } from '../../shared/api/ServerEventsProvider';
import { useBridge } from '../../shared/bridge/BridgeProvider';
import { IconButton } from '../../shared/ui';
import { useT } from '../../shared/i18n';
import { cn } from '../../shared/lib/cn';

function NavItem({ to, icon, label, end }: { to: string; icon: ReactNode; label: string; end?: boolean }) {
  return (
    <NavLink
      to={to}
      end={end}
      className={({ isActive }) =>
        cn(
          'flex items-center gap-2.5 rounded-md px-3 py-1.5 text-sm font-medium transition-colors',
          isActive ? 'bg-surface text-text shadow-card' : 'text-muted hover:bg-surface-2 hover:text-text',
        )
      }
    >
      {icon}
      {label}
    </NavLink>
  );
}

export function ConnectionBanner() {
  const t = useT();
  if (useServerConnected()) return null;
  return (
    <div role="status" className="flex items-center gap-2 bg-warning-soft px-4 py-1.5 text-[13px] text-warning">
      <WifiOff size={14} />
      {t('status.reconnecting')}
    </div>
  );
}

/** Full app shell for a normal browser tab. */
export function AppLayout() {
  const t = useT();
  const navigate = useNavigate();
  const { available } = useBridge();
  const inChat = useMatch('/chat/*');
  return (
    <div className="flex h-full">
      <aside className="flex w-[var(--mc-sidebar-width)] shrink-0 flex-col border-r border-border bg-surface-2/50">
        <div className="flex h-14 items-center gap-2.5 px-4">
          <img src="/favicon.png" alt="" width={22} height={22} />
          <span className="font-semibold">{t('app.name')}</span>
        </div>
        <nav className="flex flex-col gap-0.5 px-2">
          <NavItem to="/" end icon={<Library size={16} />} label={t('nav.library')} />
          <div className="flex items-center">
            <div className="flex-1">
              <NavItem to="/chat" icon={<MessageCircle size={16} />} label={t('nav.chat')} />
            </div>
            <IconButton size="sm" label={t('nav.newChat')} onClick={() => navigate('/chat')} className="ml-1">
              <Plus size={15} />
            </IconButton>
          </div>
          {available && <NavItem to="/capture" icon={<FolderInput size={16} />} label={t('capture.title')} />}
          <NavItem to="/settings" icon={<Settings size={16} />} label={t('nav.settings')} />
        </nav>
        <div className="mt-5 min-h-0 flex-1 overflow-y-auto px-2">
          <p className="px-3 pb-1 text-[11px] font-semibold tracking-wide text-subtle uppercase">{t('nav.recentChats')}</p>
          <ConversationList />
        </div>
        <div className="border-t border-border px-2">
          <StatusPanel />
        </div>
      </aside>
      <main className={cn('flex min-w-0 flex-1 flex-col', inChat ? 'overflow-hidden' : 'overflow-y-auto')}>
        <ConnectionBanner />
        <ExtensionBanner />
        <div className="min-h-0 flex-1">
          <Outlet />
        </div>
      </main>
    </div>
  );
}
