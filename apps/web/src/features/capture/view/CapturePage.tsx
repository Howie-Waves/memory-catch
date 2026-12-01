import { useMemo, useState } from 'react';
import { FolderInput, PlugZap } from 'lucide-react';
import type { OpenTab } from '@memory-catch/contract';
import { useCatchTabs, useOpenTabs } from '../model/useOpenTabs';
import { useBridge } from '../../../shared/bridge/BridgeProvider';
import { Button, Checkbox, EmptyState, Favicon, Skeleton, Switch, useToast } from '../../../shared/ui';
import { useT } from '../../../shared/i18n';
import { useSurface } from '../../../shared/lib/surface';
import { cn } from '../../../shared/lib/cn';

const IDLE_MS = 24 * 3_600_000;

function idleFor(tab: OpenTab, now: number): string | null {
  if (!tab.lastAccessed) return null;
  const hours = (now - tab.lastAccessed) / 3_600_000;
  if (hours < 1) return null;
  return hours < 24 ? `${Math.floor(hours)}h` : `${Math.floor(hours / 24)}d`;
}

export function CapturePage() {
  const t = useT();
  const toast = useToast();
  const surface = useSurface();
  const { available, checked } = useBridge();
  const tabs = useOpenTabs();
  const catchTabs = useCatchTabs();
  const [onlyIdle, setOnlyIdle] = useState(false);
  const [close, setClose] = useState(true);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const now = Date.now();

  const visible = useMemo(
    () => (tabs.data ?? []).filter((tab) => !onlyIdle || (!tab.active && !tab.pinned && tab.lastAccessed !== undefined && now - tab.lastAccessed >= IDLE_MS)),
    [tabs.data, onlyIdle, now],
  );

  if (!checked) return <div className="p-4"><Skeleton className="h-40" /></div>;
  if (!available) return <EmptyState icon={<PlugZap size={36} strokeWidth={1.5} />} title={t('capture.title')} body={t('capture.needsExtension')} />;

  const allSelected = visible.length > 0 && visible.every((tab) => selected.has(tab.tabId));
  const toggle = (id: number, on: boolean) =>
    setSelected((current) => {
      const next = new Set(current);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  const submit = () =>
    catchTabs.mutate(
      { tabIds: [...selected], close },
      {
        onSuccess: (result) => {
          toast.success(result.queued ? t('capture.queued') : t('capture.done', { n: result.captured }));
          setSelected(new Set());
        },
        onError: (e) => toast.error(e.message),
      },
    );

  return (
    <div className={cn('flex h-full flex-col', surface === 'sidepanel' ? 'p-3' : 'mx-auto max-w-3xl px-6 py-8')}>
      {surface !== 'sidepanel' && <h1 className="mb-4 text-xl font-semibold">{t('capture.title')}</h1>}
      <div className="mb-2 flex flex-wrap items-center gap-3">
        <Checkbox checked={allSelected} onChange={(on) => setSelected(on ? new Set(visible.map((tab) => tab.tabId)) : new Set())} label={t('capture.selectAll')} />
        <Switch checked={onlyIdle} onChange={setOnlyIdle} label={<span className="text-[13px] text-muted">{t('capture.onlyIdle')}</span>} />
      </div>
      {tabs.isLoading && <Skeleton className="h-40" />}
      {tabs.data && visible.length === 0 && <p className="py-8 text-center text-sm text-muted">{t('capture.none')}</p>}
      <ul className="flex-1 space-y-px overflow-y-auto rounded-md border border-border bg-surface p-1">
        {visible.map((tab) => {
          const idle = idleFor(tab, now);
          return (
            <li key={tab.tabId}>
              <label className="flex cursor-pointer items-center gap-2.5 rounded-sm px-2 py-1.5 hover:bg-surface-2">
                <input type="checkbox" className="h-4 w-4 accent-[var(--mc-accent)]" checked={selected.has(tab.tabId)} onChange={(e) => toggle(tab.tabId, e.target.checked)} />
                <Favicon src={tab.favIconUrl} domain={(() => { try { return new URL(tab.url).hostname; } catch { return '?'; } })()} size={16} />
                <span className="min-w-0 flex-1 truncate text-[13px]" title={tab.url}>
                  {tab.title || tab.url}
                </span>
                {tab.groupTitle && <span className="shrink-0 text-[11px] text-subtle">{tab.groupTitle}</span>}
                {idle && <span className="shrink-0 text-[11px] text-warning">{t('capture.idleFor', { d: idle })}</span>}
              </label>
            </li>
          );
        })}
      </ul>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <Button variant="primary" icon={<FolderInput size={15} />} disabled={!selected.size} loading={catchTabs.isPending} onClick={submit}>
          {t('capture.catchSelected', { n: selected.size })}
        </Button>
        <Switch checked={close} onChange={setClose} label={<span className="text-[13px] text-muted">{t('capture.closeAfter')}</span>} />
      </div>
    </div>
  );
}
