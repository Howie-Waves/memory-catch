import { Outlet, ScrollRestoration, useLocation, useNavigate } from 'react-router';
import { ExternalLink } from 'lucide-react';
import { ConnectionBanner, PairingBanner } from '../../features/system/view/Banners';
import { Tabs } from '../../shared/ui';
import { useT } from '../../shared/i18n';
import { cn } from '../../shared/lib/cn';

const TABS = ['page', 'chat', 'capture', 'search'] as const;
type PanelTab = (typeof TABS)[number];

/** Compact shell inside the extension's side panel, next to the page the user is on. */
export function SidePanelLayout() {
  const t = useT();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const current = TABS.find((tab) => pathname.startsWith(`/${tab}`));
  return (
    <div className={cn('flex min-h-dvh flex-col', current === 'chat' && 'h-dvh')}>
      <header className="sticky top-0 z-30 flex h-11 shrink-0 items-center gap-1 border-b border-border bg-bg px-2">
        <Tabs<PanelTab | ''>
          label={t('nav.label')}
          value={current ?? ''}
          onChange={(tab) => navigate(`/${tab}`)}
          className="mc-scroll max-w-full overflow-x-auto"
          options={TABS.map((tab) => ({ value: tab, label: t(`panel.${tab}`) }))}
        />
        <a href="/" target="_blank" rel="noreferrer" title={t('panel.openApp')} aria-label={t('panel.openApp')} className="ml-auto shrink-0 rounded-md p-1.5 text-muted hover:bg-surface-3/70 hover:text-text">
          <ExternalLink size={15} />
        </a>
      </header>
      <ConnectionBanner />
      <PairingBanner />
      <main className="min-h-0 flex-1">
        <Outlet />
      </main>
      <ScrollRestoration />
    </div>
  );
}
