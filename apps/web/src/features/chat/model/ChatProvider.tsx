import { createContext, useContext, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { createChatStore, type ChatStore } from '@memory-catch/client';
import { useApi } from '../../../shared/api/client';
import { qk } from '../../../shared/api/queryKeys';

const ChatContext = createContext<ChatStore | null>(null);

/** Holds the conversations of this window above the pages, so that looking at something else does not cut off an answer. */
export function ChatProvider({ children }: { children: ReactNode }) {
  const api = useApi();
  const client = useQueryClient();
  const [store] = useState(() =>
    createChatStore({
      stream: (request, opts) => api.chat(request, opts),
      onChange: (id) => {
        void client.invalidateQueries({ queryKey: qk.conversations });
        void client.invalidateQueries({ queryKey: qk.conversation(id) });
      },
    }),
  );
  return <ChatContext.Provider value={store}>{children}</ChatContext.Provider>;
}

export function useChatStore(): ChatStore {
  const store = useContext(ChatContext);
  if (!store) throw new Error('useChatStore must be used inside <ChatProvider>');
  return store;
}
