import { NavLink, useNavigate, useParams } from 'react-router';
import { Trash2 } from 'lucide-react';
import { useConversations, useDeleteConversation } from '../model/useChat';
import { useT } from '../../../shared/i18n';
import { cn } from '../../../shared/lib/cn';

/** Recent conversations, for the sidebar. */
export function ConversationList({ limit = 12 }: { limit?: number }) {
  const t = useT();
  const navigate = useNavigate();
  const { id } = useParams();
  const { data } = useConversations();
  const remove = useDeleteConversation();
  const conversations = data?.conversations.slice(0, limit) ?? [];
  if (!conversations.length) return <p className="px-3 py-1 text-xs text-subtle">{t('chat.noHistory')}</p>;
  return (
    <ul className="space-y-px">
      {conversations.map((conversation) => (
        <li key={conversation.id} className="group relative">
          <NavLink
            to={`/chat/${conversation.id}`}
            className={({ isActive }) =>
              cn('block truncate rounded-md py-1 pr-7 pl-3 text-[13px] transition-colors', isActive ? 'bg-surface-3 text-text' : 'text-muted hover:bg-surface-2 hover:text-text')
            }
            title={conversation.title}
          >
            {conversation.title}
          </NavLink>
          <button
            type="button"
            aria-label={t('chat.delete')}
            title={t('chat.delete')}
            onClick={async () => {
              await remove(conversation.id);
              if (id === conversation.id) navigate('/chat');
            }}
            className="absolute top-1/2 right-1 -translate-y-1/2 rounded p-1 text-subtle opacity-0 group-hover:opacity-100 hover:text-danger"
          >
            <Trash2 size={13} />
          </button>
        </li>
      ))}
    </ul>
  );
}
