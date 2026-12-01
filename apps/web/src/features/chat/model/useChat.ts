import { useCallback, useEffect, useReducer, useRef } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { chatReducer, initialChatState, type ChatState } from '@memory-catch/client';
import type { AgentAction, CatchTabsAction, OpenItemsAction, OpenTab } from '@memory-catch/contract';
import { useApi } from '../../../shared/api/client';
import { qk } from '../../../shared/api/queryKeys';
import { useBridge } from '../../../shared/bridge/BridgeProvider';
import { useSurface } from '../../../shared/lib/surface';
import { useOpenItems } from '../../open/model/useOpenItems';

export interface UseChatOptions {
  /** Called when the server created a new conversation for the first message. */
  onConversationCreated?: (id: string) => void;
}

let localCounter = 0;

/**
 * Chat session state: streams turns from the API through the shared, framework-
 * agnostic chatReducer, attaches the browser's open tabs as context when the
 * extension is available, and executes the actions the assistant proposes.
 */
export function useChat(conversationId: string | undefined, opts: UseChatOptions = {}) {
  const api = useApi();
  const client = useQueryClient();
  const surface = useSurface();
  const { bridge, available, checked } = useBridge();
  const openItems = useOpenItems();
  const [state, dispatch] = useReducer(chatReducer, initialChatState);
  const stateRef = useRef<ChatState>(state);
  stateRef.current = state;
  const abortRef = useRef<AbortController | null>(null);
  const callbacks = useRef(opts);
  callbacks.current = opts;

  const needsLoad = Boolean(conversationId) && conversationId !== state.conversationId;
  const conversation = useQuery({
    queryKey: qk.conversation(conversationId ?? ''),
    queryFn: () => api.getConversation(conversationId!),
    enabled: needsLoad,
    retry: false,
  });

  useEffect(() => {
    if (conversation.data && conversation.data.id === conversationId) dispatch({ type: 'load', conversation: conversation.data });
  }, [conversation.data, conversationId]);

  useEffect(() => {
    if (!conversationId && stateRef.current.conversationId && !stateRef.current.streaming) dispatch({ type: 'reset' });
  }, [conversationId]);

  useEffect(() => () => abortRef.current?.abort(), []);

  const readOpenTabs = useCallback(async (): Promise<OpenTab[] | undefined> => {
    if (!bridge || !available) return undefined;
    try {
      return (await bridge.call('getOpenTabs', { scope: 'window' }, 3_000)).tabs;
    } catch {
      return undefined;
    }
  }, [bridge, available]);

  const send = useCallback(
    async (text: string) => {
      const message = text.trim();
      if (!message || stateRef.current.streaming) return;
      const controller = new AbortController();
      abortRef.current = controller;
      dispatch({ type: 'send', text: message, localId: `local-${++localCounter}`, createdAt: new Date().toISOString() });
      const openTabs = await readOpenTabs();
      const existing = stateRef.current.conversationId;
      try {
        const stream = api.chat(
          {
            conversationId: existing ?? undefined,
            message,
            context: {
              surface,
              timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
              openTabs,
              ...(checked ? { extension: available ? ('connected' as const) : ('missing' as const) } : {}),
            },
          },
          { signal: controller.signal },
        );
        for await (const event of stream) {
          dispatch({ type: 'event', event });
          if (event.type === 'start' && !existing) callbacks.current.onConversationCreated?.(event.conversationId);
        }
        if (stateRef.current.streaming) dispatch({ type: 'abort' });
      } catch (error) {
        if (controller.signal.aborted) dispatch({ type: 'abort' });
        else {
          dispatch({ type: 'event', event: { type: 'error', code: 'network', message: error instanceof Error ? error.message : String(error) } });
          dispatch({ type: 'abort' });
        }
      } finally {
        abortRef.current = null;
        void client.invalidateQueries({ queryKey: qk.conversations });
      }
    },
    [api, client, readOpenTabs, surface, available, checked],
  );

  const stop = useCallback(() => {
    abortRef.current?.abort();
    dispatch({ type: 'abort' });
  }, []);

  const report = useCallback(
    async (action: AgentAction, outcome: 'done' | 'dismissed', result?: string) => {
      const id = stateRef.current.conversationId;
      const updated = { ...action, state: outcome, ...(result ? { result } : {}) } as AgentAction;
      dispatch({ type: 'action_updated', action: updated });
      if (id) await api.reportAction(id, action.id, { state: outcome, result }).catch(() => undefined);
    },
    [api],
  );

  const runOpenAction = useCallback(
    async (action: OpenItemsAction): Promise<number> => {
      const known = new Map(stateRef.current.messages.flatMap((m) => m.citations).map((c) => [c.id, c.url]));
      const targets = [
        ...(await Promise.all(action.itemIds.map(async (id) => ({ id, url: known.get(id) ?? (await api.getItem(id)).url })))),
        ...(action.pages ?? []).map((page) => ({ url: page.url })),
      ];
      const opened = await openItems(targets, { groupTitle: action.groupTitle });
      await report(action, 'done', `已打开 ${opened} 个页面`);
      return opened;
    },
    [api, openItems, report],
  );

  const runCatchAction = useCallback(
    async (action: CatchTabsAction, tabIds: number[], close: boolean): Promise<number> => {
      if (!bridge || !available) throw new Error('extension unavailable');
      const result = await bridge.call('catchTabs', { tabIds, close, source: 'agent', sessionName: action.sessionName });
      await report(action, 'done', `已收纳 ${result.captured} 个标签页${result.queued ? '（暂存在扩展中，稍后同步）' : ''}`);
      void client.invalidateQueries({ queryKey: qk.sessionsRoot });
      return result.captured;
    },
    [bridge, available, report, client],
  );

  const dismissAction = useCallback((action: AgentAction) => report(action, 'dismissed'), [report]);

  return {
    state,
    send,
    stop,
    runOpenAction,
    runCatchAction,
    dismissAction,
    loading: needsLoad && conversation.isLoading,
    loadError: conversation.error,
    canUseTabs: available,
  };
}

export function useConversations() {
  const api = useApi();
  return useQuery({ queryKey: qk.conversations, queryFn: () => api.listConversations() });
}

export function useDeleteConversation() {
  const api = useApi();
  const client = useQueryClient();
  return useCallback(
    async (id: string) => {
      await api.deleteConversation(id);
      client.removeQueries({ queryKey: qk.conversation(id) });
      await client.invalidateQueries({ queryKey: qk.conversations });
    },
    [api, client],
  );
}
