import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { SendOptions } from '@memory-catch/client';
import type { AgentAction, CatchTabsAction, ChatFocus, OpenItemsAction, OpenTab } from '@memory-catch/contract';
import { useApi } from '../../../shared/api/client';
import { qk } from '../../../shared/api/queryKeys';
import { useBridge } from '../../../shared/bridge/BridgeProvider';
import { useSurface } from '../../../shared/lib/surface';
import { useT } from '../../../shared/i18n';
import { useOpenItems } from '../../open/model/useOpenItems';
import { useChatStore } from './ChatProvider';

export interface UseChatOptions {
  /** What a new conversation is about: a page or a topic. */
  focus?: ChatFocus;
  /** The new conversation got its id. Not called when the user has moved on to something else by then. */
  onStarted?: (id: string) => void;
}

/**
 * One conversation: its messages, sending (with the browser's open tabs as context when the extension is there)
 * and carrying out what the assistant proposes. `undefined` is a conversation that has not been started yet.
 */
export function useChat(conversationId: string | undefined, { focus, onStarted }: UseChatOptions = {}) {
  const api = useApi();
  const client = useQueryClient();
  const store = useChatStore();
  const surface = useSurface();
  const t = useT();
  const { bridge, available, checked } = useBridge();
  const openItems = useOpenItems();
  const id = conversationId ?? null;
  const state = useSyncExternalStore(store.subscribe, () => store.state(id));

  const stored = useQuery({
    queryKey: qk.conversation(conversationId ?? ''),
    queryFn: () => api.getConversation(conversationId!),
    enabled: Boolean(conversationId) && !state.streaming,
    retry: false,
  });
  useEffect(() => {
    if (stored.data) store.load(stored.data);
  }, [stored.data, store]);

  const started = useRef<((id: string) => void) | undefined>(undefined);
  useEffect(() => {
    started.current = conversationId ? undefined : onStarted;
    return () => {
      started.current = undefined;
    };
  });

  const readOpenTabs = useCallback(async (): Promise<OpenTab[] | undefined> => {
    if (!bridge || !available) return undefined;
    try {
      return (await bridge.call('getOpenTabs', { scope: 'window' }, 3_000)).tabs;
    } catch {
      return undefined;
    }
  }, [bridge, available]);

  const about = focus && `${focus.type}:${focus.id}`;
  const options = useCallback(
    (): SendOptions => ({
      context: async () => ({
        surface,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        openTabs: await readOpenTabs(),
        ...(checked ? { extension: available ? ('connected' as const) : ('missing' as const) } : {}),
        ...(focus ? { focus } : {}),
      }),
      onStarted: (created) => started.current?.(created),
    }),
    // `about` stands for `focus`, whose object is a new one on every render
    [surface, readOpenTabs, available, checked, about],
  );
  const send = useCallback((text: string) => store.send(id, text, options()), [store, id, options]);
  const retry = useCallback(() => (id ? store.retry(id, options()) : Promise.resolve()), [store, id, options]);
  const stop = useCallback(() => store.stop(id), [store, id]);

  const report = useCallback(
    async (action: AgentAction, outcome: 'done' | 'dismissed', result?: string) => {
      if (!id) return;
      store.updateAction(id, { ...action, state: outcome, ...(result ? { result } : {}) });
      await api.reportAction(id, action.id, { state: outcome, result }).catch(() => undefined);
    },
    [api, store, id],
  );
  const runOpenAction = useCallback(
    async (action: OpenItemsAction): Promise<number> => {
      const known = new Map(store.state(id).messages.flatMap((m) => m.citations).map((c) => [c.id, c.url]));
      const targets = [
        ...(await Promise.all(action.itemIds.map(async (itemId) => ({ id: itemId, url: known.get(itemId) ?? (await api.getItem(itemId)).url })))),
        ...(action.pages ?? []).map((page) => ({ url: page.url })),
      ];
      const opened = await openItems(targets, { groupTitle: action.groupTitle });
      await report(action, 'done', t('item.openedN', { n: opened }));
      return opened;
    },
    [api, store, id, openItems, report, t],
  );
  const runCatchAction = useCallback(
    async (action: CatchTabsAction, tabIds: number[], close: boolean): Promise<number> => {
      if (!bridge || !available) throw new Error(t('chat.needsExtension'));
      const result = await bridge.call('catchTabs', { tabIds, close, source: 'agent', sessionName: action.sessionName });
      await report(action, 'done', result.queued ? t('capture.queued') : t('capture.done', { n: result.captured }));
      void client.invalidateQueries({ queryKey: qk.sessionsRoot });
      return result.captured;
    },
    [bridge, available, report, client, t],
  );
  const dismissAction = useCallback((action: AgentAction) => report(action, 'dismissed'), [report]);

  return {
    state,
    send,
    retry,
    stop,
    runOpenAction,
    runCatchAction,
    dismissAction,
    loading: Boolean(conversationId) && !state.messages.length && stored.isLoading,
    missing: stored.isError && !state.messages.length,
    canUseTabs: available,
  };
}

export type Chat = ReturnType<typeof useChat>;
