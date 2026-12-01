import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { ArrowUp, MessageCircle, Square } from 'lucide-react';
import { useChat } from '../model/useChat';
import { useHealth } from '../../system/model/useSystem';
import { Button, EmptyState, IconButton, Skeleton } from '../../../shared/ui';
import { useT, type MessageKey } from '../../../shared/i18n';
import { useSurface } from '../../../shared/lib/surface';
import { cn } from '../../../shared/lib/cn';
import { ChatMessage } from './ChatMessage';

const SUGGESTIONS: MessageKey[] = ['chat.suggestion.1', 'chat.suggestion.2', 'chat.suggestion.3', 'chat.suggestion.4'];

function Composer({ streaming, onSend, onStop, autoFocus }: { streaming: boolean; onSend: (text: string) => void; onStop: () => void; autoFocus?: boolean }) {
  const t = useT();
  const [value, setValue] = useState('');
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
  }, [value]);
  const submit = () => {
    if (!value.trim() || streaming) return;
    onSend(value);
    setValue('');
  };
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submit();
    }
  };
  return (
    <div className="flex items-end gap-2 rounded-lg border border-border bg-surface p-2 shadow-card focus-within:border-accent">
      <textarea
        ref={ref}
        rows={1}
        autoFocus={autoFocus}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={onKeyDown}
        placeholder={t('chat.placeholder')}
        aria-label={t('chat.placeholder')}
        className="max-h-[200px] min-h-[36px] flex-1 resize-none bg-transparent px-2 py-1.5 text-[14px] leading-relaxed text-text placeholder:text-subtle focus:outline-none"
      />
      {streaming ? (
        <IconButton label={t('chat.stop')} onClick={onStop} className="bg-surface-2 text-text">
          <Square size={14} fill="currentColor" />
        </IconButton>
      ) : (
        <IconButton label={t('chat.send')} onClick={submit} disabled={!value.trim()} className="bg-accent text-accent-ink hover:bg-accent-hover hover:text-accent-ink">
          <ArrowUp size={18} />
        </IconButton>
      )}
    </div>
  );
}

export function ChatPage() {
  const t = useT();
  const navigate = useNavigate();
  const surface = useSurface();
  const compact = surface === 'sidepanel';
  const { id } = useParams();
  const [params] = useSearchParams();
  const health = useHealth();
  const chat = useChat(id, { onConversationCreated: (cid) => navigate(`/chat/${cid}`, { replace: true }) });
  const scroller = useRef<HTMLDivElement>(null);
  const autoSent = useRef(false);

  const initial = params.get('q');
  useEffect(() => {
    if (initial && !id && !autoSent.current) {
      autoSent.current = true;
      void chat.send(initial);
    }
  }, [initial, id, chat]);

  const messages = chat.state.messages;
  const last = messages.at(-1);
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 160;
    if (nearBottom || last?.role === 'user') el.scrollTo({ top: el.scrollHeight });
  }, [messages.length, last?.text, last?.toolTrace.length, last?.role]);

  const handlers = { onOpen: chat.runOpenAction, onCatch: chat.runCatchAction, onDismiss: chat.dismissAction, canUseTabs: chat.canUseTabs };
  const noModel = health.data && !health.data.llm.configured;

  return (
    <div className="flex h-full flex-col">
      <div ref={scroller} className="flex-1 overflow-y-auto">
        <div className={cn('mx-auto flex w-full flex-col gap-6', compact ? 'px-3 py-4' : 'max-w-3xl px-6 py-8')}>
          {noModel && (
            <div className="rounded-md bg-warning-soft px-3 py-2 text-[13px] text-warning">
              {t('chat.noModel')}{' '}
              <Link to="/settings" className="font-medium underline">
                {t('chat.configure')}
              </Link>
            </div>
          )}
          {chat.loading && <Skeleton className="h-32" />}
          {!chat.loading && messages.length === 0 && (
            <EmptyState
              icon={<MessageCircle size={36} strokeWidth={1.5} />}
              title={t('chat.empty.title')}
              body={t('chat.empty.body')}
              action={
                <div className="mt-2 flex max-w-lg flex-wrap justify-center gap-2">
                  {SUGGESTIONS.map((key) => (
                    <Button key={key} size="sm" onClick={() => void chat.send(t(key))}>
                      {t(key)}
                    </Button>
                  ))}
                </div>
              }
            />
          )}
          {messages.map((message) => (
            <ChatMessage key={message.id} message={message} handlers={handlers} compact={compact} />
          ))}
        </div>
      </div>
      <div className={cn('mx-auto w-full', compact ? 'px-3 pb-3' : 'max-w-3xl px-6 pb-6')}>
        <Composer streaming={chat.state.streaming} onSend={(text) => void chat.send(text)} onStop={chat.stop} autoFocus={!initial} />
      </div>
    </div>
  );
}
