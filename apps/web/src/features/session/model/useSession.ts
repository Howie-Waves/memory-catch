import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useApi } from '../../../shared/api/client';
import { qk } from '../../../shared/api/queryKeys';

export function useSession(id: number) {
  const api = useApi();
  return useQuery({ queryKey: qk.session(id), queryFn: () => api.getSession(id), enabled: Number.isFinite(id), retry: false });
}

/** Archive / restore / delete every item of a session at once. */
export function useSessionBulk() {
  const api = useApi();
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ ids, action }: { ids: number[]; action: 'archive' | 'unarchive' | 'delete' }) => api.bulkItems({ ids, action }),
    onSuccess: () => {
      for (const key of [qk.sessionsRoot, qk.itemsRoot, qk.stats, qk.facets, ['session'] as const]) void client.invalidateQueries({ queryKey: key });
    },
  });
}

export function useRenameSession() {
  const api = useApi();
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, name }: { id: number; name: string }) => api.renameSession(id, name),
    onSuccess: (detail) => {
      client.setQueryData(qk.session(detail.id), detail);
      void client.invalidateQueries({ queryKey: qk.sessionsRoot });
    },
  });
}
