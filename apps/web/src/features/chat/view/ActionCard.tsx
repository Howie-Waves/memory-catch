import { useState } from 'react';
import { Check, FolderInput, SquareArrowOutUpRight } from 'lucide-react';
import type { AgentAction, CatchTabsAction, OpenItemsAction } from '@memory-catch/contract';
import { Button, Checkbox, Switch, useToast } from '../../../shared/ui';
import { useT } from '../../../shared/i18n';

interface ActionHandlers {
  onOpen: (action: OpenItemsAction) => Promise<number>;
  onCatch: (action: CatchTabsAction, tabIds: number[], close: boolean) => Promise<number>;
  onDismiss: (action: AgentAction) => Promise<void>;
  canUseTabs: boolean;
}

function Resolved({ action }: { action: AgentAction }) {
  const t = useT();
  return (
    <p className="flex items-center gap-1.5 text-[13px] text-muted">
      <Check size={14} className={action.state === 'done' ? 'text-success' : ''} />
      {action.state === 'done' ? (action.result ?? '') : t('chat.dismissed')}
    </p>
  );
}

function OpenCard({ action, onOpen, onDismiss }: { action: OpenItemsAction } & ActionHandlers) {
  const t = useT();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  if (action.state !== 'proposed') return <Resolved action={action} />;
  const count = action.itemIds.length + (action.pages?.length ?? 0);
  return (
    <div className="flex flex-col gap-2">
      {action.pages?.length ? (
        <ul className="space-y-1 rounded-md border border-border bg-surface p-2 text-[13px]">
          {action.pages.map((page) => (
            <li key={page.url} className="truncate" title={page.url}>
              {page.title || page.url}
              <span className="ml-1.5 text-xs text-subtle">{t('chat.fromHistory')}</span>
            </li>
          ))}
        </ul>
      ) : null}
    <div className="flex flex-wrap items-center gap-2">
      <Button
        variant="primary"
        size="sm"
        loading={busy}
        icon={<SquareArrowOutUpRight size={14} />}
        onClick={async () => {
          setBusy(true);
          try {
            const opened = await onOpen(action);
            toast.success(t('chat.opened', { n: opened }));
          } catch (e) {
            toast.error((e as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        {t('chat.openItems', { n: count })}
      </Button>
      <Button variant="ghost" size="sm" onClick={() => void onDismiss(action)}>
        {t('chat.dismiss')}
      </Button>
    </div>
    </div>
  );
}

function CatchCard({ action, onCatch, onDismiss, canUseTabs }: { action: CatchTabsAction } & ActionHandlers) {
  const t = useT();
  const toast = useToast();
  const [selected, setSelected] = useState(() => new Set(action.tabs.map((tab) => tab.tabId)));
  const [close, setClose] = useState(action.closeAfter);
  const [busy, setBusy] = useState(false);
  if (action.state !== 'proposed') return <Resolved action={action} />;
  const toggle = (id: number, on: boolean) =>
    setSelected((current) => {
      const next = new Set(current);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  return (
    <div className="flex flex-col gap-2.5">
      <ul className="max-h-56 space-y-1 overflow-y-auto rounded-md border border-border bg-surface p-2">
        {action.tabs.map((tab) => (
          <li key={tab.tabId} className="truncate">
            <Checkbox checked={selected.has(tab.tabId)} onChange={(on) => toggle(tab.tabId, on)} label={<span className="truncate text-[13px]" title={tab.url}>{tab.title || tab.url}</span>} />
          </li>
        ))}
      </ul>
      {canUseTabs ? (
        <div className="flex flex-wrap items-center gap-3">
          <Button
            variant="primary"
            size="sm"
            loading={busy}
            disabled={selected.size === 0}
            icon={<FolderInput size={14} />}
            onClick={async () => {
              setBusy(true);
              try {
                const caught = await onCatch(action, [...selected], close);
                toast.success(t('chat.caught', { n: caught }));
              } catch (e) {
                toast.error((e as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            {t('chat.catchTabs', { n: selected.size })}
          </Button>
          <Switch checked={close} onChange={setClose} label={<span className="text-[13px] text-muted">{t('chat.closeAfter')}</span>} />
          <Button variant="ghost" size="sm" onClick={() => void onDismiss(action)}>
            {t('chat.dismiss')}
          </Button>
        </div>
      ) : (
        <p className="text-[13px] text-warning">{t('chat.needsExtension')}</p>
      )}
    </div>
  );
}

export function ActionCard(props: { action: AgentAction } & ActionHandlers) {
  return (
    <div className="rounded-md border border-accent/30 bg-accent-soft/40 p-3">
      {props.action.type === 'open_items' ? <OpenCard {...props} action={props.action} /> : <CatchCard {...props} action={props.action} />}
    </div>
  );
}
