import type { InfiniteData, QueryClient } from '@tanstack/react-query';
import type {
  ItemDetail,
  ItemSummary,
  ListItemsResponse,
  ListSessionsResponse,
  SearchResponse,
  SessionDetail,
} from '@memory-catch/contract';
import { qk } from './queryKeys';

/** Applies an updated item summary to every cached list/detail that contains it — no refetch needed. */
export function patchItemEverywhere(client: QueryClient, item: ItemSummary): void {
  const replace = <T extends { id: number }>(list: T[]): T[] => list.map((i) => (i.id === item.id ? { ...i, ...item } : i));

  client.setQueriesData<InfiniteData<ListItemsResponse>>({ queryKey: qk.itemsRoot }, (data) =>
    data ? { ...data, pages: data.pages.map((page) => ({ ...page, items: replace(page.items) })) } : data,
  );
  client.setQueriesData<InfiniteData<ListSessionsResponse>>({ queryKey: qk.sessionsRoot }, (data) =>
    data
      ? { ...data, pages: data.pages.map((page) => ({ ...page, sessions: page.sessions.map((s) => ({ ...s, preview: replace(s.preview) })) })) }
      : data,
  );
  client.setQueriesData<SessionDetail>({ queryKey: ['session'] }, (data) => (data ? { ...data, items: replace(data.items) } : data));
  client.setQueriesData<SearchResponse>({ queryKey: qk.searchRoot }, (data) =>
    data ? { ...data, hits: data.hits.map((hit) => (hit.item.id === item.id ? { ...hit, item: { ...hit.item, ...item } } : hit)) } : data,
  );
  client.setQueryData<ItemDetail>(qk.item(item.id), (data) => (data ? { ...data, ...item } : data));
}

export function removeItemEverywhere(client: QueryClient, id: number): void {
  client.setQueriesData<InfiniteData<ListItemsResponse>>({ queryKey: qk.itemsRoot }, (data) =>
    data ? { ...data, pages: data.pages.map((page) => ({ ...page, items: page.items.filter((i) => i.id !== id) })) } : data,
  );
  client.setQueriesData<InfiniteData<ListSessionsResponse>>({ queryKey: qk.sessionsRoot }, (data) =>
    data
      ? {
          ...data,
          pages: data.pages.map((page) => ({
            ...page,
            sessions: page.sessions.map((s) => (s.preview.some((p) => p.id === id) ? { ...s, preview: s.preview.filter((p) => p.id !== id), itemCount: s.itemCount - 1 } : s)),
          })),
        }
      : data,
  );
  client.setQueriesData<SearchResponse>({ queryKey: qk.searchRoot }, (data) => (data ? { ...data, hits: data.hits.filter((h) => h.item.id !== id) } : data));
  client.removeQueries({ queryKey: qk.item(id) });
}
