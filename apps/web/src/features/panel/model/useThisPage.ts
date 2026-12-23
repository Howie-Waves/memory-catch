import { useEffect } from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { useApi } from '../../../shared/api/client';
import { qk } from '../../../shared/api/queryKeys';
import { useBridge } from '../../../shared/bridge/BridgeProvider';

/** The page in front of the user (side panel): what the extension is doing with it, and what is known about it. */
export function useThisPage() {
  const api = useApi();
  const client = useQueryClient();
  const { bridge, available } = useBridge();

  const active = useQuery({
    queryKey: ['activeTab'],
    queryFn: () => bridge!.call('getActiveTab', {}, 3_000),
    enabled: Boolean(bridge && available),
    // the countdown until a page counts as read
    refetchInterval: (query) => (query.state.data?.state === 'reading' ? 1_000 : 5_000),
    staleTime: 0,
  });
  useEffect(() => bridge?.onEvent('activeTabChanged', () => void client.invalidateQueries({ queryKey: ['activeTab'] })), [bridge, client]);

  const tab = active.data?.tab ?? null;
  const web = Boolean(tab && /^https?:/.test(tab.url));
  const context = useQuery({
    queryKey: qk.pageContext(tab?.url ?? ''),
    queryFn: () => api.pageContext({ url: tab!.url, title: tab!.title }),
    enabled: web,
    placeholderData: keepPreviousData,
  });

  // a page that was just remembered now has a saved copy
  const state = active.data?.state ?? null;
  useEffect(() => {
    if (state === 'remembered') void client.invalidateQueries({ queryKey: qk.pageContextRoot });
  }, [state, client]);

  return { tab, state, secondsLeft: active.data?.secondsLeft ?? null, loading: active.isLoading, context: web ? context.data : undefined };
}
