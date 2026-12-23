import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router';
import { ArrowDown, ChevronDown, EllipsisVertical, FileText, MessageCircle, Pencil, Plus, Shapes, Trash2, X } from 'lucide-react';
import type { ChatFocus, ConversationSummary } from '@memory-catch/contract';
import { useChat } from '../model/useChat';
import { useConversations } from '../model/useConversations';
import { useItem } from '../../item/model/useItem';
import { busiest, useTopic, useTopics } from '../../topics/model/useTopics';
import { useHealth } from '../../system/model/useSystem';
import { EmptyState, IconButton, Menu, MenuItem, MenuSeparator, Skeleton } from '../../../shared/ui';
import { useT, type MessageKey } from '../../../shared/i18n';
import { useSurface } from '../../../shared/lib/surface';
import { cn } from '../../../shared/lib/cn';
import { ChatMessage, type MessageHandlers } from './ChatMessage';
import { Composer } from './Composer';
import { useConversationHandlers } from './useConversationHandlers';

const FOCUS_SUGGESTIONS: Record<ChatFocus['type'], MessageKey[]> = {
  item: ['chat.suggestion.item.1', 'chat.suggestion.item.2', 'chat.suggestion.item.3'],
  topic: ['chat.suggestion.topic.1', 'chat.suggestion.topic.2', 'chat.suggestion.topic.3'],
};

/** Questions to start with, about what the user has been reading lately when that is known. */
function useSuggestions(about: ChatFocus['type'] | undefined, canUseTabs: boolean): string[] {
  const t = useT();
  const [first, second] = busiest(useTopics().data?.topics ?? [], 2);
  if (about) return FOCUS_SUGGESTIONS[about].map((key) => t(key));
  return [
    t('chat.suggestion.papers'),
    first ? t('chat.suggestion.summary', { topic: first.name }) : t('chat.suggestion.find'),
    second ? t('chat.suggestion.reread', { topic: second.name }) : t('chat.suggestion.reading'),
    ...(canUseTabs ? [t('chat.suggestion.tabs')] : []),
  ];
}

/** "Ask about this page" and "ask about this topic" arrive as /chat?item=12 and /chat?topic=3. */
function useFocus(): { focus?: ChatFocus; title?: string } {
  const [params] = useSearchParams();
  const item = Number(params.get('item') ?? NaN);
  const topic = Number(params.get('topic') ?? NaN);
  const itemTitle = useItem(item).data?.title;
  const topicName = useTopic(topic).data?.name;
  if (Number.isInteger(item)) return { focus: { type: 'item', id: item }, title: itemTitle };
  if (Number.isInteger(topic)) return { focus: { type: 'topic', id: topic }, title: topicName };
  return {};
}

function FocusChip({ focus, title, onRemove }: { focus: ChatFocus; title: string; onRemove?: () => void }) {
  const t = useT();
  const Icon = focus.type === 'item' ? FileText : Shapes;
  return (
    <span className="inline-flex max-w-full min-w-0 items-center gap-1.5 rounded-full border border-mark-line bg-mark-soft py-0.5 pr-1 pl-2.5 text-[13px]">
      <Icon size={13} className="shrink-0" />
      <Link to={focus.type === 'item' ? `/items/${focus.id}` : `/topics/${focus.id}`} className="truncate pr-1.5 hover:underline" title={title}>
        {title}
      </Link>
      {onRemove && (
        <button type="button" onClick={onRemove} aria-label={t('chat.dropFocus')} title={t('chat.dropFocus')} className="rounded-full p-0.5 text-muted hover:text-text">
          <X size={13} />
        </button>
      )}
    </span>
  );
}

/** In the side panel there is no list of conversations next to the chat, so it opens from the title. */
function PanelHeader({ current, conversations }: { current: ConversationSummary | undefined; conversations: ConversationSummary[] }) {
  const t = useT();
  const navigate = useNavigate();
  const handlers = useConversationHandlers();
  return (
    <header className="flex h-10 shrink-0 items-center gap-1 border-b border-border px-2">
      <Menu
        label={t('nav.recentChats')}
        align="start"
        className="mc-scroll max-h-[60vh] w-[260px] overflow-y-auto"
        triggerClassName="flex min-w-0 items-center gap-1 rounded-md px-2 py-1 text-[13px] font-medium hover:bg-surface-2"
        trigger={
          <>
            <span className="max-w-[200px] truncate">{current?.title ?? t('nav.newChat')}</span>
            <ChevronDown size={14} className="shrink-0 text-subtle" />
          </>
        }
      >
        {conversations.slice(0, 15).map((conversation) => (
          <MenuItem key={conversation.id} onSelect={() => navigate(`/chat/${conversation.id}`)}>
            <span className={cn('block max-w-[220px] truncate', conversation.id === current?.id && 'font-semibold')}>{conversation.title}</span>
          </MenuItem>
        ))}
        {current && (
          <>
            <MenuSeparator />
            <MenuItem icon={<Trash2 size={14} />} danger onSelect={() => void handlers.remove(current)}>
              {t('chat.delete')}
            </MenuItem>
          </>
        )}
      </Menu>
      <IconButton size="sm" label={t('nav.newChat')} onClick={() => navigate('/chat')} className="ml-auto">
        <Plus size={16} />
      </IconButton>
    </header>
  );
}

function PageHeader({ current }: { current: ConversationSummary }) {
  const t = useT();
  const handlers = useConversationHandlers();
  return (
    <header className="flex h-12 shrink-0 items-center gap-3 border-b border-border px-6">
      <h1 className="truncate text-sm font-semibold">{current.title}</h1>
      {current.focus && <FocusChip focus={current.focus} title={current.focus.title} />}
      <span className="ml-auto" />
      <Menu label={t('common.more')} trigger={<EllipsisVertical size={16} />}>
        <MenuItem icon={<Pencil size={14} />} onSelect={() => void handlers.rename(current)}>
          {t('common.rename')}
        </MenuItem>
        <MenuItem icon={<Trash2 size={14} />} danger onSelect={() => void handlers.remove(current)}>
          {t('chat.delete')}
        </MenuItem>
      </Menu>
    </header>
  );
}

/** Keeps the end of the conversation in view while it grows, unless the user scrolled up to read. */
function useStickToEnd(change: unknown, asked: number) {
  const ref = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const [away, setAway] = useState(false);
  const toEnd = useCallback(() => {
    stick.current = true;
    ref.current?.scrollTo({ top: ref.current.scrollHeight });
  }, []);
  const onScroll = () => {
    const el = ref.current;
    if (!el) return;
    stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    setAway(!stick.current);
  };
  useEffect(() => toEnd(), [asked, toEnd]);
  useEffect(() => {
    if (stick.current) toEnd();
  }, [change, toEnd]);
  return { ref, onScroll, away, toEnd };
}

export function ChatPage() {
  const t = useT();
  const navigate = useNavigate();
  const compact = useSurface() === 'sidepanel';
  const { id } = useParams();
  const { key: visit } = useLocation();
  const [params] = useSearchParams();
  const { focus, title: focusTitle } = useFocus();
  const health = useHealth();
  const conversations = useConversations().data?.conversations ?? [];
  const current = conversations.find((conversation) => conversation.id === id);
  const chat = useChat(id, { focus, onStarted: (created) => navigate(`/chat/${created}`, { replace: true }) });
  const { state, send, retry } = chat;
  const { messages, streaming } = state;

  // a question handed over by the search box: asked once per visit
  const question = params.get('q');
  const asked = useRef<string>(undefined);
  useEffect(() => {
    if (!question || id || asked.current === visit) return;
    asked.current = visit;
    void send(question);
  }, [question, id, visit, send]);

  const last = messages.at(-1);
  const end = useStickToEnd(`${last?.text.length}-${last?.toolTrace.length}-${last?.status}-${last?.actions.length}`, messages.length);
  const { runOpenAction, runCatchAction, dismissAction, canUseTabs } = chat;
  const handlers = useMemo<MessageHandlers>(() => ({ runOpenAction, runCatchAction, dismissAction, canUseTabs }), [runOpenAction, runCatchAction, dismissAction, canUseTabs]);
  const noModel = health.data && !health.data.llm.configured;
  const about = current?.focus?.type ?? focus?.type;
  const suggestions = useSuggestions(about, canUseTabs);
  const column = cn('mx-auto w-full', compact ? 'px-3' : 'max-w-[760px] px-6');

  return (
    <div className="flex h-full flex-col">
      {compact ? <PanelHeader current={current} conversations={conversations} /> : current && <PageHeader current={current} />}
      <div className="relative min-h-0 flex-1">
        <div ref={end.ref} onScroll={end.onScroll} className="mc-scroll h-full overflow-y-auto">
          <div className={cn(column, 'flex min-h-full flex-col gap-7 py-6')}>
            {noModel && (
              <p className="rounded-md bg-warning-soft px-3.5 py-2.5 text-[13px] text-warning">
                {t('chat.noModel')}{' '}
                <Link to="/settings/models" className="font-medium underline">
                  {t('chat.configure')}
                </Link>
              </p>
            )}
            {chat.loading && <Skeleton className="h-32" />}
            {chat.missing && (
              <EmptyState
                title={t('chat.notFound')}
                action={
                  <Link to="/chat" className="mc-link">
                    {t('nav.newChat')}
                  </Link>
                }
              />
            )}
            {!id && !messages.length && (
              <div className="my-auto flex flex-col gap-4 py-8">
                {!compact && <MessageCircle size={28} strokeWidth={1.5} className="text-subtle" />}
                <h2 className={cn('font-semibold tracking-tight', compact ? 'text-lg' : 'text-2xl')}>{t(focus ? 'chat.empty.focusTitle' : 'chat.empty.title')}</h2>
                {focus && focusTitle ? (
                  <div className="flex">
                    <FocusChip focus={focus} title={focusTitle} onRemove={() => navigate('/chat', { replace: true })} />
                  </div>
                ) : (
                  <p className="max-w-lg text-sm text-muted">{t('chat.empty.body')}</p>
                )}
                <ul className="mt-1 flex flex-col items-start gap-1.5">
                  {suggestions.map((suggestion) => (
                    <li key={suggestion}>
                      <button type="button" onClick={() => void send(suggestion)} className="rounded-md border border-border bg-surface px-3 py-1.5 text-left text-sm text-muted transition-colors hover:border-border-strong hover:text-text">
                        {suggestion}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {messages.map((message, i) => (
              <ChatMessage key={message.id} message={message} handlers={handlers} compact={compact} onRetry={id && i === messages.length - 1 && !streaming ? () => void retry() : undefined} />
            ))}
          </div>
        </div>
        {end.away && messages.length > 0 && (
          <IconButton label={t('chat.toEnd')} onClick={end.toEnd} look="floating" className="mc-rise absolute bottom-3 left-1/2 -translate-x-1/2">
            <ArrowDown size={16} />
          </IconButton>
        )}
      </div>
      <div className={cn(column, compact ? 'pb-3' : 'pb-6')}>
        <Composer key={id ?? 'new'} streaming={streaming} placeholder={t(about ? `chat.placeholder.${about}` : 'chat.placeholder')} onSend={(text) => void send(text)} onStop={chat.stop} autoFocus />
      </div>
    </div>
  );
}
