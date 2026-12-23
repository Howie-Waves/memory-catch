import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { BulkItemsRequest } from '@memory-catch/contract';
import { useApi } from '../../../shared/api/client';
import { patchItemEverywhere, removeItemsEverywhere } from '../../../shared/api/cache';
import { qk } from '../../../shared/api/queryKeys';

/** What can be done to one or many saved pages at once. */
export function useItemActions() {
  const api = useApi();
  const client = useQueryClient();

  const bulk = useMutation({
    mutationFn: async (request: BulkItemsRequest) => {
      let affected = 0;
      for (let i = 0; i < request.ids.length; i += 500) affected += (await api.bulkItems({ ...request, ids: request.ids.slice(i, i + 500) })).affected;
      return affected;
    },
    onSuccess: (_affected, request) => {
      if (request.action === 'delete') removeItemsEverywhere(client, request.ids);
      else for (const id of request.ids) void client.invalidateQueries({ queryKey: qk.item(id) });
      for (const key of [qk.itemsRoot, qk.sessionsRoot, qk.sessionRoot, qk.stats, qk.facets, qk.searchRoot, qk.topicsRoot]) void client.invalidateQueries({ queryKey: key });
    },
  });
  const reprocess = useMutation({
    mutationFn: (id: number) => api.reprocessItem(id),
    onSuccess: (summary) => patchItemEverywhere(client, summary),
  });
  return { bulk, reprocess };
}
