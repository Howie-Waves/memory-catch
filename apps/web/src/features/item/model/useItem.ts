import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { PatchItemRequest } from '@memory-catch/contract';
import { useApi } from '../../../shared/api/client';
import { patchItemEverywhere } from '../../../shared/api/cache';
import { qk } from '../../../shared/api/queryKeys';

export function useItem(id: number) {
  const api = useApi();
  return useQuery({ queryKey: qk.item(id), queryFn: () => api.getItem(id), enabled: Number.isFinite(id), retry: false });
}

/** Saved pages about the same thing. */
export function useRelated(id: number, enabled = true) {
  const api = useApi();
  return useQuery({ queryKey: qk.related(id), queryFn: async () => api.related(id, 6), enabled: enabled && Number.isFinite(id) });
}

export function usePatchItem(id: number) {
  const api = useApi();
  const client = useQueryClient();
  return useMutation({
    mutationFn: (patch: PatchItemRequest) => api.patchItem(id, patch),
    onSuccess: (detail) => {
      client.setQueryData(qk.item(id), detail);
      patchItemEverywhere(client, detail);
      void client.invalidateQueries({ queryKey: qk.facets });
    },
  });
}
