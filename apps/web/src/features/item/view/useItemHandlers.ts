import { useMemo } from 'react';
import type { ItemSummary } from '@memory-catch/contract';
import { useItemActions } from '../model/useItemActions';
import { useOpenItems } from '../../open/model/useOpenItems';
import { useAsk, useToast } from '../../../shared/ui';
import { useT } from '../../../shared/i18n';

type Target = Pick<ItemSummary, 'id' | 'url'>;

/** Everything the lists can do with saved pages, one or many: with questions, messages and "undo" (view concerns). */
export function useItemHandlers() {
  const t = useT();
  const toast = useToast();
  const { confirm, ask } = useAsk();
  const { mutate } = useItemActions().bulk;
  const openItems = useOpenItems();

  return useMemo(() => {
    const onError = (e: Error) => toast.error(e.message);
    return {
      open(items: Target[], options: { groupTitle?: string } = {}) {
        openItems(
          items.map(({ id, url }) => ({ id, url })),
          { ...options, newWindow: items.length > 1 },
        ).then((n) => items.length > 1 && toast.success(t('item.openedN', { n })), onError);
      },
      archive(ids: number[], archived: boolean) {
        const run = (on: boolean, onSuccess?: (n: number) => void) => mutate({ ids, action: on ? 'archive' : 'unarchive' }, { onSuccess, onError });
        run(archived, (n) => toast.success(t(archived ? 'item.archivedN' : 'item.unarchivedN', { n }), { label: t('common.undo'), onClick: () => run(!archived) }));
      },
      /** Resolves true when the pages are gone. */
      async remove(ids: number[]): Promise<boolean> {
        const agreed = await confirm({ title: t('item.deleteTitle', { n: ids.length }), body: t('item.deleteBody'), action: t('item.delete'), danger: true });
        if (!agreed) return false;
        return new Promise((resolve) =>
          mutate(
            { ids, action: 'delete' },
            {
              onSuccess: () => resolve(true),
              onError: (e) => {
                onError(e);
                resolve(false);
              },
            },
          ),
        );
      },
      async addTags(ids: number[]) {
        const text = await ask({ title: t('item.addTagsTitle', { n: ids.length }), placeholder: t('item.addTagsPlaceholder'), action: t('common.add'), maxLength: 200 });
        const tags = [...new Set((text ?? '').split(/[\s,，、#]+/).filter(Boolean))].map((tag) => tag.slice(0, 40)).slice(0, 10);
        if (tags.length) mutate({ ids, action: 'add_tags', tags }, { onSuccess: (n) => toast.success(t('item.taggedN', { n })), onError });
      },
    };
  }, [t, toast, confirm, ask, mutate, openItems]);
}

export type ItemHandlers = ReturnType<typeof useItemHandlers>;
