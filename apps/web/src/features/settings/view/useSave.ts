import { useCallback } from 'react';
import type { SettingsUpdateInput } from '@memory-catch/contract';
import { useUpdateSettings } from '../model/useSettings';
import { useToast } from '../../../shared/ui';
import { useT } from '../../../shared/i18n';

/** Saves a part of the settings and says so. */
export function useSave() {
  const t = useT();
  const toast = useToast();
  const { mutate, isPending } = useUpdateSettings();
  const save = useCallback(
    (update: SettingsUpdateInput) => mutate(update, { onSuccess: () => toast.success(t('settings.saved')), onError: (e) => toast.error(e.message) }),
    [mutate, toast, t],
  );
  return { save, saving: isPending };
}
