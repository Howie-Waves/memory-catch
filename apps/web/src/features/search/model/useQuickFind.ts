import type { HistoryEntry, SearchHit } from '@memory-catch/contract';
import { useDebounced, useSearchResults } from './useSearch';

const NOTHING: { hits: SearchHit[]; history: HistoryEntry[]; terms: string[] } = { hits: [], history: [], terms: [] };

/** A few results while the user is still typing. */
export function useQuickFind(text: string) {
  const typed = text.trim();
  const query = useDebounced(typed, 160);
  const { data, isFetching } = useSearchResults(query, { limit: 6 });
  const found = typed && query && data ? { hits: data.hits, history: data.history.slice(0, 3), terms: data.terms } : NOTHING;
  return { ...found, busy: Boolean(typed) && (isFetching || query !== typed) };
}
