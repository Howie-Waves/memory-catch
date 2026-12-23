import { memo, useMemo } from 'react';
import { Link } from 'react-router';
import { AlertTriangle, Check, ChevronRight, RotateCcw, X } from 'lucide-react';
import { parseMarkdown, splitCitations } from '@memory-catch/client';
import type { ItemSummary, ToolTraceEntry, UIMessage } from '@memory-catch/contract';
import type { Chat } from '../model/useChat';
import { ItemRow, itemPath } from '../../item/view/ItemRow';
import { useItemHandlers } from '../../item/view/useItemHandlers';
import { Button, CopyButton, Markdown, Spinner } from '../../../shared/ui';
import { useT } from '../../../shared/i18n';
import { cn } from '../../../shared/lib/cn';
import { ActionCard } from './ActionCard';

function Step({ entry }: { entry: ToolTraceEntry }) {
  // the assistant's own words between two lookups
  if (entry.name === 'note') return <li className="whitespace-pre-wrap">{entry.label}</li>;
  return (
    <li className="flex items-start gap-2">
      <span className="mt-[3px] flex w-3 shrink-0 justify-center">
        {entry.ok === null ? <Spinner size={12} /> : entry.ok ? <Check size={12} className="text-success" /> : <X size={12} className="text-warning" />}
      </span>
      <span>
        {entry.label}
        {entry.summary && <span className="text-subtle"> · {entry.summary}</span>}
      </span>
    </li>
  );
}

/** What was looked up for an answer: visible while it happens, folded away afterwards. */
function Steps({ message, working }: { message: UIMessage; working: boolean }) {
  const t = useT();
  const steps = message.toolTrace;
  if (!steps.length) return null;
  const list = (
    <ul className="space-y-1 text-[13px] text-muted">
      {steps.map((entry) => (
        <Step key={entry.id} entry={entry} />
      ))}
    </ul>
  );
  if (working) return list;
  return (
    <details className="group">
      <summary className="inline-flex list-none items-center gap-1 rounded-sm text-[13px] text-muted select-none hover:text-text [&::-webkit-details-marker]:hidden">
        <ChevronRight size={13} className="transition-transform group-open:rotate-90" />
        {t('chat.steps', { n: steps.filter((entry) => entry.name !== 'note').length || steps.length })}
      </summary>
      <div className="mt-1.5 ml-1.5 border-l border-border pl-3.5">{list}</div>
    </details>
  );
}

function Citation({ item, number }: { item: ItemSummary; number: number }) {
  return (
    <Link
      to={itemPath(item.id)}
      title={`${item.title}\n${item.domain}`}
      className="mx-0.5 inline-flex h-[1.3em] min-w-[1.3em] items-center justify-center rounded-sm bg-mark-soft px-1 align-[0.1em] text-[0.76em] leading-none font-semibold tabular-nums transition-colors hover:bg-mark hover:text-mark-text"
    >
      {number}
    </Link>
  );
}

/** The answer without the marks for its sources, for pasting elsewhere. */
const plainAnswer = (text: string) =>
  splitCitations(text)
    .map((part) => (part.type === 'text' ? part.text : ''))
    .join('')
    .replace(/[ \t]+([。，、；：！？.,;:!?])/g, '$1');

export type MessageHandlers = Pick<Chat, 'runOpenAction' | 'runCatchAction' | 'dismissAction' | 'canUseTabs'>;

export const ChatMessage = memo(function ChatMessage({ message, handlers, compact, onRetry }: { message: UIMessage; handlers: MessageHandlers; compact?: boolean; onRetry?: () => void }) {
  const t = useT();
  const { open } = useItemHandlers();
  const blocks = useMemo(() => parseMarkdown(message.text), [message.text]);
  if (message.role === 'user') {
    return (
      <div className="flex justify-end">
        <div className="max-w-[85%] rounded-lg rounded-br-sm bg-surface-3/80 px-4 py-2 text-[15px] leading-relaxed break-words whitespace-pre-wrap">{message.text}</div>
      </div>
    );
  }
  const streaming = message.status === 'streaming';
  const working = streaming && !message.text;
  return (
    <div className="group/message flex flex-col gap-3">
      <Steps message={message} working={working} />
      {working && !message.toolTrace.some((entry) => entry.ok === null) && (
        <p className="flex items-center gap-2 text-[13px] text-muted">
          <Spinner size={13} />
          {t('chat.thinking')}
        </p>
      )}
      {message.text && (
        <Markdown
          blocks={blocks}
          copyLabel={t('common.copy')}
          className={cn('leading-[1.75]', compact ? 'text-sm' : 'text-[15px]', streaming && 'mc-caret')}
          citation={(id) => {
            // never show references the service did not verify
            const index = message.citations.findIndex((item) => item.id === id);
            return index < 0 ? null : <Citation item={message.citations[index]!} number={index + 1} />;
          }}
        />
      )}
      {message.status === 'error' && message.error && (
        <div className="flex items-start gap-2.5 rounded-md bg-danger-soft px-3.5 py-2.5 text-[13px] text-danger">
          <AlertTriangle size={15} className="mt-0.5 shrink-0" />
          <div className="min-w-0">
            <p className="break-words">{message.error.message}</p>
            {message.error.code === 'llm_error' && (
              <Link to="/settings/models" className="font-medium underline">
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
        <section aria-label={t('chat.sources')} className="rounded-md border border-border bg-surface py-1">
          {message.citations.map((item, index) => (
            <ItemRow key={item.id} item={item} compact handlers={{ open }} lead={<span className="mt-1 w-3 shrink-0 text-right text-xs font-semibold text-subtle tabular-nums">{index + 1}</span>} />
          ))}
        </section>
      )}
      {!streaming && (message.text || onRetry) && (
        <div className={cn('-ml-1.5 flex items-center gap-1 transition-opacity', !onRetry && 'opacity-0 group-focus-within/message:opacity-100 group-hover/message:opacity-100')}>
          {message.text && <CopyButton text={plainAnswer(message.text)} label={t('common.copy')} />}
          {onRetry && (
            <Button variant="ghost" size="sm" icon={<RotateCcw size={13} />} onClick={onRetry}>
              {t('chat.retry')}
            </Button>
          )}
        </div>
      )}
    </div>
  );
});
