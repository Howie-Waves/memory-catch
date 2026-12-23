import { useEffect, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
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

/**
 * Searches saved pages and, for pages that were never saved, the browsing history. Keeps showing the previous
 * results while the next ones load. `literal`: no reading of time, type or site out of the words.
 */
export function useSearchResults(q: string, { literal, limit = 30 }: { literal?: boolean; limit?: number } = {}) {
  const api = useApi();
  const query = q.trim();
  return useQuery({
    queryKey: qk.search(query, { literal, limit }),
    queryFn: () => api.search({ q: query, limit, ...(literal ? { literal: true } : {}) }),
    enabled: query.length > 0,
    placeholderData: keepPreviousData,
  });
}
