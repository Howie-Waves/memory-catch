import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useApi } from '../../../shared/api/client';
import { qk } from '../../../shared/api/queryKeys';

export function useSession(id: number) {
  const api = useApi();
  return useQuery({ queryKey: qk.session(id), queryFn: () => api.getSession(id), enabled: Number.isFinite(id), retry: false });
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
