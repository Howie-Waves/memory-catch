import { useState } from 'react';
import { NavLink } from 'react-router';
import { EllipsisVertical, Pencil, Trash2 } from 'lucide-react';
import type { ConversationSummary } from '@memory-catch/contract';
import { useConversationBusy, useConversations } from '../model/useConversations';
import { Menu, MenuItem, Spinner } from '../../../shared/ui';
import { useT } from '../../../shared/i18n';
import { cn } from '../../../shared/lib/cn';
import { useConversationHandlers } from './useConversationHandlers';

function Entry({ conversation, handlers }: { conversation: ConversationSummary; handlers: ReturnType<typeof useConversationHandlers> }) {
  const t = useT();
  const busy = useConversationBusy(conversation.id);
  return (
    <li className="group relative flex items-center">
      <NavLink
        to={`/chat/${conversation.id}`}
        title={conversation.title}
        className={({ isActive }) =>
          cn('block min-w-0 flex-1 truncate rounded-md py-1 pr-8 pl-2.5 text-[13px] transition-colors', isActive ? 'bg-surface-3/80 text-text' : 'text-muted hover:bg-surface-3/50 hover:text-text')
        }
      >
        {conversation.title}
      </NavLink>
      {busy && <Spinner size={12} className="absolute right-2 text-subtle group-hover:hidden" />}
      <div className="absolute right-0.5 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 has-[[aria-expanded=true]]:opacity-100">
        <Menu
          label={t('common.more')}
          trigger={<EllipsisVertical size={14} />}
          triggerClassName="inline-flex h-6 w-6 items-center justify-center rounded-sm text-muted hover:bg-surface-3 hover:text-text"
        >
          <MenuItem icon={<Pencil size={14} />} onSelect={() => void handlers.rename(conversation)}>
            {t('common.rename')}
          </MenuItem>
          <MenuItem icon={<Trash2 size={14} />} danger onSelect={() => void handlers.remove(conversation)}>
            {t('chat.delete')}
          </MenuItem>
        </Menu>
      </div>
    </li>
  );
}

/** Recent conversations, for the sidebar. */
export function ConversationList({ limit = 10 }: { limit?: number }) {
  const t = useT();
  const { data } = useConversations();
  const handlers = useConversationHandlers();
  const [all, setAll] = useState(false);
  const conversations = data?.conversations ?? [];
  if (!conversations.length) return null;
  return (
    <section>
      <h2 className="px-2.5 pb-1 text-xs font-medium text-subtle">{t('nav.recentChats')}</h2>
      <ul className="space-y-px">
        {conversations.slice(0, all ? undefined : limit).map((conversation) => (
          <Entry key={conversation.id} conversation={conversation} handlers={handlers} />
        ))}
      </ul>
      {conversations.length > limit && (
        <button type="button" onClick={() => setAll(!all)} className="mt-0.5 px-2.5 py-1 text-xs text-subtle hover:text-text">
          {all ? t('chat.showLess') : t('chat.showAll', { n: conversations.length })}
        </button>
      )}
    </section>
  );
}
