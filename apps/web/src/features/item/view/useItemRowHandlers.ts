import { useCallback } from 'react';
import type { ItemSummary } from '@memory-catch/contract';
import { useItemActions } from '../../library/model/useLibrary';
import { useOpenItems } from '../../open/model/useOpenItems';
import { useToast } from '../../../shared/ui';
import { useT } from '../../../shared/i18n';
import type { ItemRowHandlers } from './ItemRow';

/** Wires ItemRow buttons to the model layer, with confirmations and toasts (view concerns). */
export function useItemRowHandlers(): Required<ItemRowHandlers> {
  const t = useT();
  const toast = useToast();
  const actions = useItemActions();
  const openItems = useOpenItems();

  const onOpen = useCallback(
    (item: ItemSummary) => void openItems([{ id: item.id, url: item.url }]).catch((e: Error) => toast.error(e.message)),
    [openItems, toast],
  );
  const onArchive = useCallback(
    (item: ItemSummary, archived: boolean) =>
      actions.setArchived.mutate(
        { item, archived },
        { onSuccess: () => toast.success(archived ? t('item.archive') : t('item.unarchive')), onError: (e) => toast.error(e.message) },
      ),
    [actions.setArchived, toast, t],
  );
  const onDelete = useCallback(
    (item: ItemSummary) => {
      if (!window.confirm(t('item.deleteConfirm'))) return;
      actions.remove.mutate(item, { onError: (e) => toast.error(e.message) });
    },
    [actions.remove, toast, t],
  );
  return { onOpen, onArchive, onDelete };
}
