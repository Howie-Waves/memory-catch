import { useInfiniteQuery, useMutation, useQueryClient, keepPreviousData } from '@tanstack/react-query';
import type { ForgetHistoryRequest } from '@memory-catch/contract';
import { useApi } from '../../../shared/api/client';
import { qk } from '../../../shared/api/queryKeys';

/** The browsing history Memory-Catch keeps (titles and links), newest first. */
export function useHistoryFeed(filters: { q?: string; domain?: string }) {
  const api = useApi();
  const query = { q: filters.q || undefined, domain: filters.domain || undefined };
  return useInfiniteQuery({
    queryKey: qk.history(query),
    queryFn: ({ pageParam }) => api.listHistory({ ...query, cursor: pageParam, limit: 80 }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    placeholderData: keepPreviousData,
    refetchOnWindowFocus: true,
  });
}

/** Saves pages from the history to the library; the service downloads their text. */
export function useSaveHistory() {
  const api = useApi();
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (ids: number[]) => {
      let saved = 0;
      for (let i = 0; i < ids.length; i += 100) saved += (await api.saveHistory(ids.slice(i, i + 100))).results.filter((r) => r.itemId !== null).length;
      return saved;
    },
    onSettled: () => {
      for (const key of [qk.historyRoot, qk.searchRoot, qk.itemsRoot, qk.stats]) void client.invalidateQueries({ queryKey: key });
    },
  });
}

/** Removes pages, or everything from one site, from the history copy (not from the browser itself). */
export function useForgetHistory() {
  const api = useApi();
  const client = useQueryClient();
  return useMutation({
    mutationFn: (request: ForgetHistoryRequest) => api.forgetHistory(request),
    onSuccess: () => {
      for (const key of [qk.historyRoot, qk.searchRoot, qk.stats]) void client.invalidateQueries({ queryKey: key });
    },
  });
}
