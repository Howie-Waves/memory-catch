import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

/** For the element around the rows: while something is selected, all of them show their checkbox (`group-data-selecting/list:`). */
export const selectableList = (count: number) => ({ 'data-selecting': count > 0 || undefined });

/** Picking several entries of a list; with Shift, everything between the last two clicks. */
export function useSelection(ids: number[]) {
  const [picked, setPicked] = useState<ReadonlySet<number>>(new Set());
  const anchor = useRef<number | null>(null);
  // `toggle` stays the same function as the list grows: otherwise every row would be drawn again
  const latest = useRef(ids);
  useEffect(() => {
    latest.current = ids;
  }, [ids]);
  // entries that left the list (deleted, filtered away) are no longer selected
  const selected = useMemo(() => new Set(ids.filter((id) => picked.has(id))), [ids, picked]);

  const toggle = useCallback((id: number, range = false) => {
    const list = latest.current;
    const from = anchor.current === null ? -1 : list.indexOf(anchor.current);
    const to = list.indexOf(id);
    anchor.current = id;
    setPicked((current) => {
      const next = new Set(current);
      if (range && from >= 0 && to >= 0) for (const between of list.slice(Math.min(from, to), Math.max(from, to) + 1)) next.add(between);
      else if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);
  const clear = useCallback(() => {
    anchor.current = null;
    setPicked(new Set());
  }, []);
  const selectAll = useCallback(() => setPicked(new Set(ids)), [ids]);
  return { selected, toggle, clear, selectAll };
}
