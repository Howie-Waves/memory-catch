import { Link } from 'react-router';
import { AlertTriangle, Check, Loader2, X } from 'lucide-react';
import type { AgentAction, CatchTabsAction, OpenItemsAction, UIMessage } from '@memory-catch/contract';
import { ItemRow } from '../../item/view/ItemRow';
import { useItemRowHandlers } from '../../item/view/useItemRowHandlers';
import { useT } from '../../../shared/i18n';
import { ActionCard } from './ActionCard';
import { MessageText } from './MessageText';

export interface MessageHandlers {
  onOpen: (action: OpenItemsAction) => Promise<number>;
  onCatch: (action: CatchTabsAction, tabIds: number[], close: boolean) => Promise<number>;
  onDismiss: (action: AgentAction) => Promise<void>;
  canUseTabs: boolean;
}

function ToolTrace({ message }: { message: UIMessage }) {
  if (!message.toolTrace.length) return null;
  return (
    <ul className="mb-2 space-y-0.5 text-xs text-muted">
      {message.toolTrace.map((entry) =>
        entry.name === 'note' ? (
          // the assistant's own narration between lookups ("找到了，我再看看细节")
          <li key={entry.id} className="py-0.5 whitespace-pre-wrap italic">
            {entry.label}
          </li>
        ) : (
          <li key={entry.id} className="flex items-center gap-1.5">
            {entry.ok === null ? (
              <Loader2 size={12} className="animate-spin text-accent" />
            ) : entry.ok ? (
              <Check size={12} className="text-success" />
            ) : (
              <X size={12} className="text-warning" />
            )}
            <span>{entry.label}</span>
            {entry.summary && <span className="text-subtle">· {entry.summary}</span>}
          </li>
        ),
      )}
    </ul>
  );
}

export function ChatMessage({ message, handlers, compact }: { message: UIMessage; handlers: MessageHandlers; compact?: boolean }) {
  const t = useT();
  const rowHandlers = useItemRowHandlers();
  if (message.role === 'user') {
    return (
      <div className="flex justify-end">
        <div className="max-w-[85%] rounded-lg rounded-br-sm bg-accent px-3.5 py-2 whitespace-pre-wrap text-accent-ink">{message.text}</div>
      </div>
    );
  }
  const streaming = message.status === 'streaming';
  const thinking = streaming && !message.text && !message.toolTrace.length;
  return (
    <div className="flex flex-col gap-2">
      <ToolTrace message={message} />
      {thinking && (
        <p className="flex items-center gap-2 text-sm text-muted">
          <Loader2 size={14} className="animate-spin" />…
        </p>
      )}
      {message.text && <MessageText text={message.text} citations={message.citations} streaming={streaming} />}
      {message.status === 'error' && message.error && (
        <div className="flex items-start gap-2 rounded-md bg-danger-soft px-3 py-2 text-[13px] text-danger">
          <AlertTriangle size={15} className="mt-0.5 shrink-0" />
          <div>
            <p>{message.error.message}</p>
            {message.error.code === 'llm_error' && (
              <Link to="/settings" className="font-medium underline">
                {t('chat.configure')}
              </Link>
            )}
          </div>
        </div>
      )}
      {message.status === 'aborted' && <p className="text-xs text-subtle">{t('chat.aborted')}</p>}
      {message.actions.map((action) => (
        <ActionCard key={action.id} action={action} {...handlers} />
      ))}
      {message.citations.length > 0 && !streaming && (
        <div className="mt-1 rounded-md border border-border bg-surface">
          <p className="border-b border-border px-3 py-1.5 text-xs font-medium text-muted">{t('chat.sources')}</p>
          <ol className="p-1">
            {message.citations.map((item, index) => (
              <li key={item.id} className="flex items-start gap-1">
                <span className="mt-2.5 ml-2 w-4 shrink-0 text-right text-[11px] font-semibold text-accent-text">{index + 1}</span>
                <div className="min-w-0 flex-1">
                  <ItemRow item={item} compact={compact} onOpen={rowHandlers.onOpen} />
                </div>
              </li>
            ))}
          </ol>
        </div>
      )}
    </div>
  );
}
