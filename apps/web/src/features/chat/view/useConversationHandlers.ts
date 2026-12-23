import { useMemo } from 'react';
import { useMatch, useNavigate } from 'react-router';
import type { ConversationSummary } from '@memory-catch/contract';
import { useConversationActions } from '../model/useConversations';
import { useAsk, useToast } from '../../../shared/ui';
import { useT } from '../../../shared/i18n';

/** Renaming and deleting conversations, with the questions that go with it. */
export function useConversationHandlers() {
  const t = useT();
  const toast = useToast();
  const { ask, confirm } = useAsk();
  const navigate = useNavigate();
  const { rename, remove } = useConversationActions();
  const shown = useMatch('/chat/:id')?.params.id;
  return useMemo(() => {
    const onError = (e: Error) => toast.error(e.message);
    return {
      async rename({ id, title }: Pick<ConversationSummary, 'id' | 'title'>) {
        const next = await ask({ title: t('chat.renameTitle'), initial: title, action: t('common.save'), maxLength: 120 });
        if (next && next !== title) rename({ id, title: next }, { onError });
      },
      async remove({ id, title }: Pick<ConversationSummary, 'id' | 'title'>) {
        if (!(await confirm({ title: t('chat.deleteTitle'), body: t('chat.deleteBody', { title }), action: t('item.delete'), danger: true }))) return;
        try {
          await remove(id);
          if (shown === id) navigate('/chat', { replace: true });
        } catch (e) {
          onError(e as Error);
        }
      },
    };
  }, [t, toast, ask, confirm, navigate, rename, remove, shown]);
}
