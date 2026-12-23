import { useState } from 'react';
import { Check, FolderInput, SquareArrowOutUpRight } from 'lucide-react';
import type { AgentAction, CatchTabsAction, OpenItemsAction } from '@memory-catch/contract';
import type { Chat } from '../model/useChat';
import { Button, Checkbox, Switch, useToast } from '../../../shared/ui';
import { useT } from '../../../shared/i18n';

type Props = Pick<Chat, 'runOpenAction' | 'runCatchAction' | 'dismissAction' | 'canUseTabs'>;

function Resolved({ action }: { action: AgentAction }) {
  const t = useT();
  return (
    <p className="flex items-center gap-1.5 text-[13px] text-muted">
      {action.state === 'done' && <Check size={14} className="text-success" />}
      {action.state === 'done' ? action.result : t('chat.dismissed')}
    </p>
  );
}

/** Runs something that takes a moment; a problem is shown as a message. */
function useBusy() {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const run = async (work: () => Promise<string>) => {
    setBusy(true);
    try {
      toast.success(await work());
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return { busy, run };
}

function OpenCard({ action, runOpenAction, dismissAction }: { action: OpenItemsAction } & Props) {
  const t = useT();
  const { busy, run } = useBusy();
  const count = action.itemIds.length + (action.pages?.length ?? 0);
  return (
    <div className="flex flex-col gap-3">
      {action.pages?.length ? (
        <ul className="space-y-1 text-[13px]">
          {action.pages.map((page) => (
            <li key={page.url} className="truncate" title={page.url}>
              {page.title || page.url}
              <span className="ml-1.5 text-xs text-subtle">{t('chat.fromHistory')}</span>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="primary" size="sm" loading={busy} icon={<SquareArrowOutUpRight size={14} />} onClick={() => void run(async () => t('item.openedN', { n: await runOpenAction(action) }))}>
          {t('chat.openItems', { n: count })}
        </Button>
        <Button variant="ghost" size="sm" onClick={() => void dismissAction(action)}>
          {t('chat.dismiss')}
        </Button>
      </div>
    </div>
  );
}

function CatchCard({ action, runCatchAction, dismissAction, canUseTabs }: { action: CatchTabsAction } & Props) {
  const t = useT();
  const { busy, run } = useBusy();
  const [selected, setSelected] = useState(() => new Set(action.tabs.map((tab) => tab.tabId)));
  const [close, setClose] = useState(action.closeAfter);
  const toggle = (id: number, on: boolean) => {
    const next = new Set(selected);
    if (on) next.add(id);
    else next.delete(id);
    setSelected(next);
  };
  return (
    <div className="flex flex-col gap-3">
      <ul className="mc-scroll max-h-56 space-y-1 overflow-y-auto">
        {action.tabs.map((tab) => (
          <li key={tab.tabId} className="truncate">
            <Checkbox
              checked={selected.has(tab.tabId)}
              onChange={(on) => toggle(tab.tabId, on)}
              label={
                <span className="truncate text-[13px]" title={tab.url}>
                  {tab.title || tab.url}
                </span>
              }
            />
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
            onClick={() => void run(async () => t('capture.done', { n: await runCatchAction(action, [...selected], close) }))}
          >
            {t('chat.catchTabs', { n: selected.size })}
          </Button>
          <Switch checked={close} onChange={setClose} label={<span className="text-[13px] text-muted">{t('capture.closeAfter')}</span>} />
          <Button variant="ghost" size="sm" onClick={() => void dismissAction(action)}>
            {t('chat.dismiss')}
          </Button>
        </div>
      ) : (
        <p className="text-[13px] text-warning">{t('chat.needsExtension')}</p>
      )}
    </div>
  );
}

/** Something the assistant would like to do; nothing happens before the user agrees. */
export function ActionCard({ action, ...props }: { action: AgentAction } & Props) {
  if (action.state !== 'proposed') return <Resolved action={action} />;
  return (
    <div className="rounded-md border border-border-strong bg-surface p-3.5">{action.type === 'open_items' ? <OpenCard {...props} action={action} /> : <CatchCard {...props} action={action} />}</div>
  );
}
