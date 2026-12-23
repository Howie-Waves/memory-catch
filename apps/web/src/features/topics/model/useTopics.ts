import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Topic } from '@memory-catch/contract';
import { useApi } from '../../../shared/api/client';
import { qk } from '../../../shared/api/queryKeys';

export function useTopics() {
  const api = useApi();
  return useQuery({ queryKey: qk.topics, queryFn: () => api.listTopics() });
}

export function useTopic(id: number) {
  const api = useApi();
  return useQuery({ queryKey: qk.topic(id), queryFn: () => api.getTopic(id), enabled: Number.isFinite(id), retry: false });
}

export function useRenameTopic() {
  const api = useApi();
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, name }: { id: number; name: string }) => api.renameTopic(id, name),
    onSuccess: (topic) => {
      client.setQueryData(qk.topic(topic.id), topic);
      void client.invalidateQueries({ queryKey: qk.topics });
    },
  });
}

/** Sorts the library into topics again right away, instead of waiting for the next run in the background. */
export function useRefreshTopics() {
  const api = useApi();
  const client = useQueryClient();
  return useMutation({ mutationFn: () => api.refreshTopics(), onSuccess: () => void client.invalidateQueries({ queryKey: qk.topicsRoot }) });
}

/** Pages of the last two weeks: what the user is busy with now. */
export const recentCount = (topic: Pick<Topic, 'weekly'>): number => (topic.weekly.at(-1) ?? 0) + (topic.weekly.at(-2) ?? 0);

export const busiest = (topics: Topic[], n: number): Topic[] =>
  [...topics]
    .filter((topic) => recentCount(topic) > 0)
    .sort((a, b) => recentCount(b) - recentCount(a) || b.lastAt.localeCompare(a.lastAt))
    .slice(0, n);
