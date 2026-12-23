import { describe, expect, it } from 'vitest';
import { parseDateBound } from '../repo/filters';
import { localDay, startOfLocalDay } from './day';

describe('days are the days of the user', () => {
  it('reads a date as the whole local day', () => {
    expect(parseDateBound('2026-11-30', 'start')).toBe(new Date(2026, 10, 30).getTime());
    expect(parseDateBound('2026-11-30', 'end')).toBe(new Date(2026, 11, 1).getTime() - 1);
    expect(parseDateBound('2026-11-30T10:00:00Z', 'end')).toBe(Date.UTC(2026, 10, 30, 10));
    expect(parseDateBound(undefined, 'start')).toBeUndefined();
  });

  it('counts days without being thrown off by clock changes', () => {
    const noon = new Date(2026, 2, 15, 12).getTime();
    const days = Array.from({ length: 60 }, (_, i) => localDay(startOfLocalDay(noon, i - 30)));
    expect(new Set(days).size).toBe(60);
    expect(days[30]).toBe('2026-03-15');
    expect([...days].sort()).toEqual(days);
  });
});
