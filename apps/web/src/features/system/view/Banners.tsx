import { useState, type ReactNode } from 'react';
import { useLocation } from 'react-router';
import { ChevronDown, PlugZap, ShieldQuestion, WifiOff } from 'lucide-react';
import { useExtensions } from '../../settings/model/useSettings';
import { useOnboarding, useServerConnection } from '../model/useSystem';
import { useBridge } from '../../../shared/bridge/BridgeProvider';
import { Button, useToast } from '../../../shared/ui';
import { useT } from '../../../shared/i18n';
import { cn } from '../../../shared/lib/cn';
import { ExtensionGuide } from './ExtensionGuide';

function Banner({ icon, children, action, alert }: { icon: ReactNode; children: ReactNode; action?: ReactNode; alert?: boolean }) {
  return (
    <div role={alert ? 'alert' : 'status'} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-border bg-warning-soft px-5 py-2 text-[13px]">
      <span className="shrink-0 text-warning">{icon}</span>
      <span className="min-w-0 flex-1">{children}</span>
      {action}
    </div>
  );
}

export function ConnectionBanner() {
  const t = useT();
  if (useServerConnection()) return null;
  return <Banner icon={<WifiOff size={15} />}>{t('status.reconnecting')}</Banner>;
}

/** The place in the settings that lists the browser extensions: it needs no banner about them. */
const CONNECTIONS = '/settings/connections';

/** Another browser (or another extension posing as Memory-Catch) wants to use the service: the user decides. */
export function PairingBanner() {
  const t = useT();
  const toast = useToast();
  const { pathname } = useLocation();
  const { extensions, answer } = useExtensions();
  const asking = extensions.find((extension) => extension.state === 'waiting');
  if (!asking || pathname === CONNECTIONS) return null;
  const respond = (allow: boolean) => answer.mutate({ id: asking.id, allow }, { onError: (e) => toast.error(e.message) });
  return (
    <Banner
      alert
      icon={<ShieldQuestion size={16} />}
      action={
        asking.outdated ? undefined : (
          <span className="flex gap-1.5">
            <Button size="sm" variant="primary" loading={answer.isPending} onClick={() => respond(true)}>
              {t('connections.allow')}
            </Button>
            <Button size="sm" onClick={() => respond(false)}>
              {t('connections.block')}
            </Button>
          </span>
        )
      }
    >
      {asking.outdated ? t('connections.askingOutdated') : asking.browser ? t('connections.asking', { browser: asking.browser }) : t('connections.askingUnknown')}
    </Banner>
  );
}

/** Pages that show how to install the extension themselves; the start page does so in its first-steps card. */
const SAY_IT_THEMSELVES = [CONNECTIONS, '/capture'];

/**
 * Without the browser extension Memory-Catch can neither remember pages nor see tabs: one line that stays while it is
 * missing, with the steps to install it.
 */
export function ExtensionBanner() {
  const t = useT();
  const { available, checked } = useBridge();
  const onboarding = useOnboarding();
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  if (!checked || available || SAY_IT_THEMSELVES.includes(pathname) || (pathname === '/' && onboarding.visible)) return null;
  return (
    <section aria-label={t('extension.missing')} className="border-b border-border bg-warning-soft px-5 py-2 text-[13px]">
      <div className="flex items-center gap-3">
        <PlugZap size={15} className="shrink-0 text-warning" />
        <p className="flex-1">
          <span className="sm:hidden">{t('extension.missing')}</span>
          <span className="max-sm:hidden">{t('extension.banner')}</span>
        </p>
        <Button size="sm" variant="ghost" aria-expanded={open} onClick={() => setOpen(!open)}>
          {t(open ? 'extension.hide' : 'extension.show')}
          <ChevronDown size={14} className={cn('transition-transform', open && 'rotate-180')} />
        </Button>
      </div>
      {open && (
        <div className="mt-2 mb-2 ml-7">
          <ExtensionGuide />
        </div>
      )}
    </section>
  );
}
