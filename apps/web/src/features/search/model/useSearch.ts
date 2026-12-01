import { useEffect, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { ItemFiltersInput } from '@memory-catch/contract';
import { useApi } from '../../../shared/api/client';
import { qk } from '../../../shared/api/queryKeys';

export function useDebounced<T>(value: T, ms = 250): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return debounced;
}

/** Hybrid search; keeps showing the previous results while the next query loads. */
export function useSearchResults(q: string, filters: ItemFiltersInput = {}, limit = 30) {
  const api = useApi();
  const query = q.trim();
  return useQuery({
    queryKey: qk.search(query, filters),
    queryFn: () => api.search({ q: query, limit, ...filters }),
    enabled: query.length > 0,
    placeholderData: keepPreviousData,
  });
}
