import { Outlet, useLocation, useNavigate } from 'react-router';
import { ExternalLink } from 'lucide-react';
import { Tabs } from '../../shared/ui';
import { useT } from '../../shared/i18n';
import { cn } from '../../shared/lib/cn';
import { ConnectionBanner } from './AppLayout';

type PanelTab = '/chat' | '/capture' | '/search';

/** Compact shell inside the extension's side panel: chat, catch and search side by side with browsing. */
export function SidePanelLayout() {
  const t = useT();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const current: PanelTab = pathname.startsWith('/capture') ? '/capture' : pathname.startsWith('/search') ? '/search' : '/chat';
  const scrolls = !pathname.startsWith('/chat');
  return (
    <div className="flex h-full flex-col">
      <header className="flex h-11 shrink-0 items-center gap-2 border-b border-border px-2.5">
        <img src="/favicon.png" alt="" width={18} height={18} />
        <Tabs<PanelTab>
          value={current}
          onChange={(to) => navigate(to)}
          options={[
            { value: '/chat', label: t('sidepanel.chat') },
            { value: '/capture', label: t('sidepanel.capture') },
            { value: '/search', label: t('sidepanel.search') },
          ]}
        />
        <a href="/" target="_blank" rel="noreferrer" title={t('sidepanel.openApp')} aria-label={t('sidepanel.openApp')} className="ml-auto rounded-md p-1.5 text-muted hover:bg-surface-2 hover:text-text">
          <ExternalLink size={15} />
        </a>
      </header>
      <ConnectionBanner />
      <main className={cn('min-h-0 flex-1', scrolls ? 'overflow-y-auto' : 'overflow-hidden')}>
        <Outlet />
      </main>
    </div>
  );
}
