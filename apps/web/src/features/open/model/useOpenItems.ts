import { useCallback } from 'react';
import { useApi } from '../../../shared/api/client';
import { useBridge } from '../../../shared/bridge/BridgeProvider';

export interface OpenTarget {
  /** Library item, when the page is saved (pages from the browser history have none). */
  id?: number;
  url: string;
}

/**
 * Reopens saved pages: through the extension when present (supports tab
 * groups and new windows), otherwise with window.open. Records each reopen
 * for the local "times recalled" metric.
 */
export function useOpenItems() {
  const api = useApi();
  const { bridge, available } = useBridge();
  return useCallback(
    async (targets: OpenTarget[], opts: { groupTitle?: string; newWindow?: boolean } = {}): Promise<number> => {
      if (!targets.length) return 0;
      let opened = 0;
      if (bridge && available) {
        const result = await bridge.call('openUrls', {
          urls: targets.map((t) => t.url),
          groupTitle: targets.length > 1 ? opts.groupTitle : undefined,
          newWindow: opts.newWindow ?? false,
        });
        opened = result.opened;
      } else {
        for (const target of targets) {
          window.open(target.url, '_blank', 'noopener,noreferrer');
          opened++;
        }
      }
      await Promise.all(targets.flatMap((t) => (t.id === undefined ? [] : [api.markOpened(t.id).catch(() => null)])));
      return opened;
    },
    [api, bridge, available],
  );
}
