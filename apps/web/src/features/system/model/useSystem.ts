import { useCallback } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useApi } from '../../../shared/api/client';
import { qk } from '../../../shared/api/queryKeys';
import { useServerConnected } from '../../../shared/api/ServerEventsProvider';
import { useBridge } from '../../../shared/bridge/BridgeProvider';
import { useStored } from '../../../shared/lib/useStored';
import { useSettings, useUpdateSettings } from '../../settings/model/useSettings';

/** False while the connection to the local service is lost. */
export const useServerConnection = useServerConnected;

export function useHealth() {
  const api = useApi();
  return useQuery({ queryKey: qk.health, queryFn: () => api.health(), refetchInterval: 30_000, retry: 1 });
}

export function useStats() {
  const api = useApi();
  return useQuery({ queryKey: qk.stats, queryFn: () => api.stats() });
}

/** Whether pages are being remembered right now, and the pause switch. */
export function useRecording() {
  const { data: settings } = useSettings();
  const { mutateAsync } = useUpdateSettings();
  const until = settings?.capture.pausedUntil ?? null;
  const paused = until !== null && Date.parse(until) > Date.now();
  const pauseUntil = useCallback((moment: Date) => mutateAsync({ capture: { pausedUntil: moment.toISOString() } }), [mutateAsync]);
  const resume = useCallback(() => mutateAsync({ capture: { pausedUntil: null } }), [mutateAsync]);
  return {
    known: settings !== undefined,
    state: !settings || settings.capture.autoRemember ? (paused ? ('paused' as const) : ('on' as const)) : ('off' as const),
    until: paused ? until : null,
    pauseUntil,
    resume,
  };
}

export type ServiceState = 'offline' | 'paused' | 'off' | 'unreachable' | 'notConfigured' | 'noExtension' | 'working' | 'demo' | 'fine';

/** Everything that can be wrong or going on, boiled down to the one thing that matters most. */
export function useServiceStatus(): { state: ServiceState; tone: 'good' | 'busy' | 'warn' | 'bad' | 'quiet'; n?: number; until?: string } {
  const connected = useServerConnected();
  const health = useHealth().data;
  const jobs = useStats().data?.jobs;
  const { available, checked } = useBridge();
  const recording = useRecording();
  if (!connected) return { state: 'offline', tone: 'bad' };
  if (recording.until) return { state: 'paused', tone: 'warn', until: recording.until };
  if (recording.state === 'off') return { state: 'off', tone: 'quiet' };
  if (checked && !available) return { state: 'noExtension', tone: 'warn' };
  if (health && !health.llm.configured) return { state: 'notConfigured', tone: 'warn' };
  if (health && !health.llm.reachable) return { state: 'unreachable', tone: 'warn' };
  const n = jobs ? jobs.queued + jobs.running : 0;
  if (n > 0) return { state: 'working', tone: 'busy', n };
  if (health?.llm.fake) return { state: 'demo', tone: 'quiet' };
  return { state: 'fine', tone: 'good' };
}

export type OnboardingStepKey = 'service' | 'extension' | 'model' | 'firstCatch';

/** First-run checklist state, derived from live health, stats and extension detection. */
export function useOnboarding() {
  const health = useHealth();
  const stats = useStats();
  const { available, checked } = useBridge();
  const [dismissed, setDismissed] = useStored<boolean | number>('memory-catch.onboarding.dismissed', false);
  const steps: { key: OnboardingStepKey; done: boolean }[] = [
    { key: 'service', done: Boolean(health.data?.ok) },
    { key: 'extension', done: available },
    { key: 'model', done: Boolean(health.data?.llm.configured) },
    { key: 'firstCatch', done: (stats.data?.items.total ?? 0) > 0 },
  ];
  const ready = health.isSuccess && stats.isSuccess && checked;
  const complete = steps.every((s) => s.done);
  return { steps, visible: ready && !dismissed && !complete, dismiss: () => setDismissed(true) };
}
