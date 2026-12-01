import type { ItemFiltersInput } from '@memory-catch/contract';

/** Every TanStack Query key in one place, so cache updates stay consistent. */
export const qk = {
  health: ['health'] as const,
  stats: ['stats'] as const,
  facets: ['facets'] as const,
  settings: ['settings'] as const,
  usage: ['usage'] as const,
  itemsRoot: ['items'] as const,
  items: (filters: ItemFiltersInput) => ['items', filters] as const,
  item: (id: number) => ['item', id] as const,
  sessionsRoot: ['sessions'] as const,
  session: (id: number) => ['session', id] as const,
  searchRoot: ['search'] as const,
  search: (q: string, filters: ItemFiltersInput) => ['search', q, filters] as const,
  conversations: ['conversations'] as const,
  conversation: (id: string) => ['conversation', id] as const,
};
