import { useMemo, useState } from 'react';
import { FolderInput, PlugZap } from 'lucide-react';
import type { OpenTab } from '@memory-catch/contract';
import { useCatchTabs, useOpenTabs } from '../model/useOpenTabs';
import { ExtensionGuide } from '../../system/view/ExtensionGuide';
import { useBridge } from '../../../shared/bridge/BridgeProvider';
import { Button, Checkbox, EmptyState, Favicon, PageHeader, Skeleton, Switch, useToast } from '../../../shared/ui';
import { useT } from '../../../shared/i18n';
import { useSurface } from '../../../shared/lib/surface';
import { useSelection } from '../../../shared/lib/useSelection';
import { cn } from '../../../shared/lib/cn';

const HOUR = 3_600_000;

const isIdle = (tab: OpenTab, now: number) => !tab.active && !tab.pinned && tab.lastAccessed !== undefined && now - tab.lastAccessed >= 24 * HOUR;

function hostOf(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
}

/** The tabs of this window: pick some, keep them, close them. */
export function CapturePage() {
  const t = useT();
  const toast = useToast();
  const compact = useSurface() === 'sidepanel';
  const { available, checked } = useBridge();
  const tabs = useOpenTabs();
  const catchTabs = useCatchTabs();
  const [onlyIdle, setOnlyIdle] = useState(false);
  const [close, setClose] = useState(true);
  const now = Date.now();
  const all = useMemo(() => tabs.data ?? [], [tabs.data]);
  const idle = all.filter((tab) => isIdle(tab, now));
  const shown = onlyIdle ? idle : all;
  const ids = shown.map((tab) => tab.tabId);
  const { selected, toggle, clear, selectAll } = useSelection(ids);

  if (!checked) return <Skeleton className="m-6 h-40" />;
  if (!available) {
    return (
      <EmptyState
        icon={<PlugZap size={34} strokeWidth={1.5} />}
        title={t('extension.missing')}
        body={
          <div className="text-left">
            <ExtensionGuide />
          </div>
        }
      />
    );
  }

  const idleFor = (tab: OpenTab) => {
    const hours = tab.lastAccessed === undefined ? 0 : Math.floor((now - tab.lastAccessed) / HOUR);
    if (hours < 1) return null;
    return hours < 24 ? t('capture.idleHours', { n: hours }) : t('capture.idleDays', { n: Math.floor(hours / 24) });
  };
  const submit = () =>
    catchTabs.mutate(
      { tabIds: [...selected], close },
      {
        onSuccess: (result) => {
          toast.success(result.queued ? t('capture.queued') : t('capture.done', { n: result.captured }));
          clear();
        },
        onError: (e) => toast.error(e.message),
      },
    );

  return (
    <div className={cn('mx-auto flex w-full flex-col', compact ? 'gap-2 p-3' : 'max-w-3xl gap-5 px-6 py-8')}>
      {!compact && <PageHeader title={t('nav.capture')} note={all.length > 0 && t('capture.open', { n: all.length })} />}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <Checkbox checked={ids.length > 0 && selected.size === ids.length} onChange={(on) => (on ? selectAll() : clear())} label={t('capture.selectAll')} />
        {idle.length > 0 && <Switch checked={onlyIdle} onChange={setOnlyIdle} label={<span className="text-[13px] text-muted">{t('capture.onlyIdle', { n: idle.length })}</span>} />}
      </div>
      {tabs.isLoading && <Skeleton className="h-40" />}
      {tabs.data && !shown.length && <EmptyState compact title={t('capture.none')} />}
      {shown.length > 0 && (
        <ul className={cn('rounded-lg border border-border bg-surface p-1', compact && '-mx-1')}>
          {shown.map((tab) => (
            <li key={tab.tabId}>
              <label className={cn('flex cursor-pointer items-center gap-3 rounded-md px-2.5 py-2', selected.has(tab.tabId) ? 'bg-mark-soft' : 'hover:bg-surface-2')}>
                <input
                  type="checkbox"
                  className="h-4 w-4 shrink-0 accent-[var(--mc-ink)]"
                  checked={selected.has(tab.tabId)}
                  onChange={() => undefined}
                  onClick={(e) => toggle(tab.tabId, e.shiftKey)}
                />
                <Favicon src={tab.favIconUrl} domain={hostOf(tab.url) || '?'} size={16} />
                <span className="min-w-0 flex-1 truncate text-sm" title={tab.url}>
                  {tab.title || tab.url}
                </span>
                {tab.groupTitle && <span className="shrink-0 text-xs text-subtle">{tab.groupTitle}</span>}
                <span className="shrink-0 text-xs text-subtle">{idleFor(tab)}</span>
              </label>
            </li>
          ))}
        </ul>
      )}
      <div className={cn('sticky bottom-0 flex flex-wrap items-center gap-x-5 gap-y-2 bg-bg/95 py-3 backdrop-blur', compact && 'pb-1')}>
        <Button variant="primary" icon={<FolderInput size={15} />} disabled={!selected.size} loading={catchTabs.isPending} onClick={submit}>
          {t('capture.catchSelected', { n: selected.size })}
        </Button>
        <Switch checked={close} onChange={setClose} label={<span className="text-[13px] text-muted">{t('capture.closeAfter')}</span>} />
      </div>
    </div>
  );
}
