import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ResurfaceResponse } from '@memory-catch/contract';
import { useApi } from '../../../shared/api/client';
import { qk } from '../../../shared/api/queryKeys';

/** How many pages were read and saved on each of the last days. */
export function useActivity(days: number) {
  const api = useApi();
  return useQuery({ queryKey: qk.activity(days), queryFn: async () => (await api.activity(days)).days });
}

/** Saved pages worth coming back to. Stays the same while the page is open. */
export function useResurface() {
  const api = useApi();
  return useQuery({ queryKey: qk.resurface, queryFn: () => api.resurface(4), staleTime: 30 * 60_000 });
}

/** "Not now": the page is not suggested again for a while. */
export function useSnooze() {
  const api = useApi();
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => api.snoozeItem(id),
    onMutate: (id) => {
      client.setQueryData<ResurfaceResponse>(qk.resurface, (data) => (data ? { items: data.items.filter((entry) => entry.item.id !== id) } : data));
    },
    onSettled: () => void client.invalidateQueries({ queryKey: qk.resurface }),
  });
}
