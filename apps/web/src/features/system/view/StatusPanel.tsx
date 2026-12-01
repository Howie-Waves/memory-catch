import { Link } from 'react-router';
import { useHealth } from '../model/useSystem';
import { useBridge } from '../../../shared/bridge/BridgeProvider';
import { useT } from '../../../shared/i18n';
import { cn } from '../../../shared/lib/cn';

function Row({ label, value, tone, to }: { label: string; value: string; tone: 'ok' | 'warn' | 'off'; to?: string }) {
  const content = (
    <span className="flex items-center justify-between gap-2 rounded-md px-3 py-1 text-xs hover:bg-surface-2">
      <span className="text-muted">{label}</span>
      <span className="flex min-w-0 items-center gap-1.5 truncate text-text">
        <span className={cn('h-1.5 w-1.5 shrink-0 rounded-full', tone === 'ok' && 'bg-success', tone === 'warn' && 'bg-warning', tone === 'off' && 'bg-danger')} />
        <span className="truncate">{value}</span>
      </span>
    </span>
  );
  return to ? <Link to={to}>{content}</Link> : content;
}

/** Service / extension / model health at a glance (sidebar footer). */
export function StatusPanel() {
  const t = useT();
  const health = useHealth();
  const { available, checked } = useBridge();
  const llm = health.data?.llm;
  return (
    <div className="space-y-0.5 py-2">
      <Row label={t('status.service')} value={health.data ? t('status.online') : t('status.offline')} tone={health.data ? 'ok' : 'off'} />
      <Row
        label={t('status.extension')}
        value={!checked ? '…' : available ? t('status.installed') : t('status.notInstalled')}
        tone={available ? 'ok' : 'warn'}
      />
      <Row
        label={t('status.model')}
        value={
          llm?.fake
            ? t('status.demo')
            : !llm?.configured
              ? t('status.notConfigured')
              : llm.reachable
                ? (llm.model ?? t('status.configured'))
                : t('status.unreachable')
        }
        tone={llm?.configured ? (llm.reachable ? 'ok' : 'off') : 'warn'}
        to="/settings"
      />
    </div>
  );
}
