import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CatchTabsParams } from '@memory-catch/contract';
import { qk } from '../../../shared/api/queryKeys';
import { useBridge } from '../../../shared/bridge/BridgeProvider';

/** Tabs open in the current browser window (needs the extension). */
export function useOpenTabs() {
  const { bridge, available } = useBridge();
  return useQuery({
    queryKey: ['openTabs'],
    queryFn: async () => (await bridge!.call('getOpenTabs', { scope: 'window' })).tabs,
    enabled: Boolean(bridge && available),
    refetchInterval: 5_000,
  });
}

export function useCatchTabs() {
  const { bridge } = useBridge();
  const client = useQueryClient();
  return useMutation({
    mutationFn: (params: Pick<CatchTabsParams, 'tabIds' | 'close'> & { sessionName?: string }) =>
      bridge!.call('catchTabs', { ...params, source: 'selection' }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ['openTabs'] });
      void client.invalidateQueries({ queryKey: qk.sessionsRoot });
      void client.invalidateQueries({ queryKey: qk.stats });
    },
  });
}
