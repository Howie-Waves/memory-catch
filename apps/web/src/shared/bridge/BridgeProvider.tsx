import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { createBrowserBridge, type BrowserBridge } from '@memory-catch/client';

interface BridgeValue {
  bridge: BrowserBridge | null;
  /** True once the extension answered. */
  available: boolean;
  /** True once detection finished (available or not). */
  checked: boolean;
}

const BridgeContext = createContext<BridgeValue>({ bridge: null, available: false, checked: true });

export interface BridgeProviderProps {
  children: ReactNode;
  /** For tests; null means there is no extension. */
  bridge?: BrowserBridge | null;
}

/** Detects the Memory-Catch extension (content script or side panel host), again whenever the user comes back to the page. */
export function BridgeProvider({ children, bridge: injected }: BridgeProviderProps) {
  const bridge = useMemo(() => (injected !== undefined ? injected : createBrowserBridge()), [injected]);
  const [available, setAvailable] = useState(Boolean(bridge?.available));
  const [checked, setChecked] = useState(bridge === null);

  useEffect(() => {
    if (!bridge) return;
    let alive = true;
    void bridge.ready().then((ok) => {
      if (!alive) return;
      setAvailable(ok);
      setChecked(true);
    });
    const off = bridge.onChange((ok) => alive && setAvailable(ok));
    const onVisible = () => document.visibilityState === 'visible' && void bridge.check();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      alive = false;
      off();
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [bridge]);

  const value = useMemo(() => ({ bridge, available, checked }), [bridge, available, checked]);
  return <BridgeContext.Provider value={value}>{children}</BridgeContext.Provider>;
}

export const useBridge = (): BridgeValue => useContext(BridgeContext);
