import { Link } from 'react-router';
import { useServiceStatus } from '../model/useSystem';
import { useI18n } from '../../../shared/i18n';
import { cn } from '../../../shared/lib/cn';

const DOTS = { good: 'bg-success', busy: 'bg-mark-line animate-pulse', warn: 'bg-warning', bad: 'bg-danger', quiet: 'bg-border-strong' };

/** The one thing worth knowing about the service right now; leads to where it can be changed. */
export function StatusLine({ narrow }: { narrow?: boolean }) {
  const { t, locale } = useI18n();
  const { state, tone, n, until } = useServiceStatus();
  const text = t(`status.${state}`, { n: n ?? 0, when: until ? new Date(until).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' }) : '' });
  const to = { unreachable: '/settings/models', notConfigured: '/settings/models', demo: '/settings/models', noExtension: '/settings/connections', paused: '/settings/privacy', off: '/settings/privacy' }[state as string];
  const content = (
    <>
      <span className={cn('h-2 w-2 shrink-0 rounded-full', DOTS[tone])} />
      {narrow ? <span className="sr-only">{text}</span> : <span className="truncate">{text}</span>}
    </>
  );
  const look = cn('flex min-w-0 items-center gap-2 rounded-md py-1.5 text-xs text-muted', narrow ? 'justify-center px-0' : 'px-2.5');
  return to ? (
    <Link to={to} title={text} className={cn(look, 'hover:bg-surface-3/50 hover:text-text')}>
      {content}
    </Link>
  ) : (
    <span title={text} className={look}>
      {content}
    </span>
  );
}
