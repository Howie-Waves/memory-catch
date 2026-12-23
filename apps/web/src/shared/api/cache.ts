import type { InfiniteData, QueryClient } from '@tanstack/react-query';
import type {
  ItemDetail,
  ItemSummary,
  ListItemsResponse,
  ListSessionsResponse,
  PageContextResponse,
  RelatedResponse,
  ResurfaceResponse,
  SearchResponse,
  SessionDetail,
  TopicDetail,
  TopicsResponse,
} from '@memory-catch/contract';
import { qk } from './queryKeys';

type Change = (item: ItemSummary) => ItemSummary | null;

/** Applies a change to every cached list that shows the item, without asking the service again. null = take it away. */
function changeItems(client: QueryClient, change: Change): void {
  const list = (items: ItemSummary[]) => items.map(change).filter((item) => item !== null);
  const holders = <T extends { item: ItemSummary }>(entries: T[]): T[] =>
    entries.flatMap((entry) => {
      const item = change(entry.item);
      return item ? [item === entry.item ? entry : { ...entry, item }] : [];
    });

  client.setQueriesData<InfiniteData<ListItemsResponse>>({ queryKey: qk.itemsRoot }, (data) =>
    data ? { ...data, pages: data.pages.map((page) => ({ ...page, items: list(page.items) })) } : data,
  );
  client.setQueriesData<InfiniteData<ListSessionsResponse>>({ queryKey: qk.sessionsRoot }, (data) =>
    data
      ? {
          ...data,
          pages: data.pages.map((page) => ({
            ...page,
            sessions: page.sessions.map((session) => {
              const preview = list(session.preview);
              return { ...session, preview, itemCount: session.itemCount - (session.preview.length - preview.length) };
            }),
          })),
        }
      : data,
  );
  client.setQueriesData<SessionDetail>({ queryKey: qk.sessionRoot }, (data) => (data ? { ...data, items: list(data.items) } : data));
  client.setQueriesData<SearchResponse>({ queryKey: qk.searchRoot }, (data) => (data ? { ...data, hits: holders(data.hits) } : data));
  client.setQueriesData<RelatedResponse>({ queryKey: qk.relatedRoot }, (data) => (data ? { ...data, related: holders(data.related) } : data));
  client.setQueriesData<ResurfaceResponse>({ queryKey: qk.resurface }, (data) => (data ? { ...data, items: holders(data.items) } : data));
  client.setQueriesData<PageContextResponse>({ queryKey: qk.pageContextRoot }, (data) =>
    data ? { ...data, item: data.item && change(data.item), related: holders(data.related) } : data,
  );
  client.setQueriesData<TopicsResponse | TopicDetail>({ queryKey: qk.topicsRoot }, (data) => {
    if (!data) return data;
    if ('topics' in data) return { ...data, topics: data.topics.map((topic) => ({ ...topic, preview: list(topic.preview) })) };
    return { ...data, items: list(data.items) };
  });
}

export function patchItemEverywhere(client: QueryClient, item: ItemSummary): void {
  changeItems(client, (old) => (old.id === item.id ? { ...old, ...item } : old));
  client.setQueryData<ItemDetail>(qk.item(item.id), (data) => (data ? { ...data, ...item } : data));
}

export function removeItemsEverywhere(client: QueryClient, ids: number[]): void {
  const gone = new Set(ids);
  changeItems(client, (old) => (gone.has(old.id) ? null : old));
  for (const id of ids) client.removeQueries({ queryKey: qk.item(id) });
}
