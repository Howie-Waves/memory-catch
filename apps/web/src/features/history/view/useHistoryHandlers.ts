import { useMemo } from 'react';
import type { HistoryEntry } from '@memory-catch/contract';
import { useForgetHistory, useSaveHistory } from '../model/useHistory';
import { useOpenItems } from '../../open/model/useOpenItems';
import { useAsk, useToast } from '../../../shared/ui';
import { useT } from '../../../shared/i18n';

/** What can be done with pages of the browsing history, with the messages that go with it. */
export function useHistoryHandlers() {
  const t = useT();
  const toast = useToast();
  const { confirm } = useAsk();
  const save = useSaveHistory().mutate;
  const forget = useForgetHistory().mutate;
  const openItems = useOpenItems();
  return useMemo(() => {
    const onError = (e: Error) => toast.error(e.message);
    return {
      open(entries: Pick<HistoryEntry, 'url' | 'itemId'>[]) {
        openItems(entries.map((entry) => ({ url: entry.url, ...(entry.itemId === null ? {} : { id: entry.itemId }) }))).catch(onError);
      },
      save(ids: number[]) {
        save(ids, { onSuccess: (n) => toast.success(t('history.savedN', { n })), onError });
      },
      forget(ids: number[]) {
        forget({ ids }, { onSuccess: (r) => toast.success(t('history.forgottenN', { n: r.removed })), onError });
      },
      async forgetSite(domain: string, never: boolean) {
        const agreed = await confirm({
          title: t(never ? 'history.neverTitle' : 'history.forgetTitle', { domain }),
          body: t(never ? 'history.neverBody' : 'history.forgetBody', { domain }),
          action: t(never ? 'history.neverAction' : 'history.forgetAction'),
          danger: true,
        });
        if (agreed) forget({ domain, exclude: never }, { onSuccess: (r) => toast.success(t('history.forgottenN', { n: r.removed })), onError });
      },
    };
  }, [t, toast, confirm, save, forget, openItems]);
}

export type HistoryHandlers = ReturnType<typeof useHistoryHandlers>;
