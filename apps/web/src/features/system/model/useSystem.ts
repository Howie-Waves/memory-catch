import { useCallback, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useApi } from '../../../shared/api/client';
import { qk } from '../../../shared/api/queryKeys';
import { useBridge } from '../../../shared/bridge/BridgeProvider';

export function useHealth() {
  const api = useApi();
  return useQuery({ queryKey: qk.health, queryFn: () => api.health(), refetchInterval: 30_000, retry: 1 });
}

export function useStats() {
  const api = useApi();
  return useQuery({ queryKey: qk.stats, queryFn: () => api.stats() });
}

export type OnboardingStepKey = 'service' | 'extension' | 'model' | 'firstCatch';
const DISMISS_KEY = 'memory-catch.onboarding.dismissed';

/** First-run checklist state, derived from live health, stats and extension detection. */
export function useOnboarding() {
  const health = useHealth();
  const stats = useStats();
  const { available, checked } = useBridge();
  const [dismissed, setDismissed] = useState(() => localStorage.getItem(DISMISS_KEY) === '1');
  const steps: { key: OnboardingStepKey; done: boolean }[] = [
    { key: 'service', done: Boolean(health.data?.ok) },
    { key: 'extension', done: available },
    { key: 'model', done: Boolean(health.data?.llm.configured) },
    { key: 'firstCatch', done: (stats.data?.items.total ?? 0) > 0 },
  ];
  const dismiss = useCallback(() => {
    localStorage.setItem(DISMISS_KEY, '1');
    setDismissed(true);
  }, []);
  const ready = health.isSuccess && stats.isSuccess && checked;
  const complete = steps.every((s) => s.done);
  return { steps, visible: ready && !dismissed && !complete, dismiss };
}
