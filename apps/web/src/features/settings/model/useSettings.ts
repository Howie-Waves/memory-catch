import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ListModelsRequestInput, SettingsUpdateInput, TestLlmRequestInput } from '@memory-catch/contract';
import { useApi } from '../../../shared/api/client';
import { qk } from '../../../shared/api/queryKeys';

export function useSettings() {
  const api = useApi();
  return useQuery({ queryKey: qk.settings, queryFn: () => api.getSettings() });
}

/** Model usage; refreshed every minute while the settings page is open (background work keeps adding to it). */
export function useUsage() {
  const api = useApi();
  return useQuery({ queryKey: qk.usage, queryFn: () => api.usage(), refetchInterval: 60_000 });
}

export function useUpdateSettings() {
  const api = useApi();
  const client = useQueryClient();
  return useMutation({
    mutationFn: (update: SettingsUpdateInput) => api.updateSettings(update),
    onSuccess: (settings) => {
      client.setQueryData(qk.settings, settings);
      void client.invalidateQueries({ queryKey: qk.health });
      void client.invalidateQueries({ queryKey: qk.stats });
    },
  });
}

export function useTestLlm() {
  const api = useApi();
  return useMutation({ mutationFn: (request: TestLlmRequestInput) => api.testLlm(request) });
}

export function useListModels() {
  const api = useApi();
  return useMutation({ mutationFn: (request: ListModelsRequestInput) => api.listModels(request) });
}

export function useMaintenance() {
  const api = useApi();
  const client = useQueryClient();
  const reindex = useMutation({ mutationFn: () => api.reindex() });
  const reprocessAll = useMutation({ mutationFn: () => api.reprocessAll() });
  const wipe = useMutation({
    mutationFn: () => api.wipe(),
    onSuccess: () => void client.invalidateQueries(),
  });
  return { reindex, reprocessAll, wipe, exportUrl: api.exportUrl(), openApiUrl: api.openApiUrl() };
}
