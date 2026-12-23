import { useMemo, useSyncExternalStore } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ConversationList } from '@memory-catch/contract';
import { useApi } from '../../../shared/api/client';
import { qk } from '../../../shared/api/queryKeys';
import { useChatStore } from './ChatProvider';

export function useConversations() {
  const api = useApi();
  return useQuery({ queryKey: qk.conversations, queryFn: () => api.listConversations() });
}

/** Whether an answer is being written in this conversation right now. */
export function useConversationBusy(id: string): boolean {
  const store = useChatStore();
  return useSyncExternalStore(store.subscribe, () => store.busy(id));
}

export function useConversationActions() {
  const api = useApi();
  const client = useQueryClient();
  const store = useChatStore();
  const rename = useMutation({
    mutationFn: ({ id, title }: { id: string; title: string }) => api.renameConversation(id, title),
    onSuccess: (summary) => {
      client.setQueryData<ConversationList>(qk.conversations, (data) => data && { conversations: data.conversations.map((c) => (c.id === summary.id ? summary : c)) });
    },
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.deleteConversation(id),
    onSuccess: (_ok, id) => {
      store.forget(id);
      client.setQueryData<ConversationList>(qk.conversations, (data) => data && { conversations: data.conversations.filter((c) => c.id !== id) });
      client.removeQueries({ queryKey: qk.conversation(id) });
    },
  });
  return useMemo(() => ({ rename: rename.mutate, remove: remove.mutateAsync }), [rename.mutate, remove.mutateAsync]);
}
