import type { ReactNode } from 'react';
import { ChevronDown, Pause } from 'lucide-react';
import { useRecording } from '../model/useSystem';
import { buttonClass, Menu, MenuItem, useToast } from '../../../shared/ui';
import { useT } from '../../../shared/i18n';

const inHours = (hours: number) => new Date(Date.now() + hours * 3_600_000);
function tomorrow(): Date {
  const date = new Date();
  date.setDate(date.getDate() + 1);
  date.setHours(8, 0, 0, 0);
  return date;
}

/** Stops remembering pages for a while: for the pages that are nobody's business. */
export function PauseMenu({ trigger, triggerClassName }: { trigger?: ReactNode; triggerClassName?: string }) {
  const t = useT();
  const toast = useToast();
  const { pauseUntil } = useRecording();
  const pause = (moment: Date) => void pauseUntil(moment).then(() => toast.success(t('recording.pausedToast')), (e: Error) => toast.error(e.message));
  return (
    <Menu
      label={t('recording.pause')}
      triggerClassName={triggerClassName ?? buttonClass()}
      trigger={
        trigger ?? (
          <>
            <Pause size={14} />
            {t('recording.pause')}
            <ChevronDown size={14} className="text-subtle" />
          </>
        )
      }
    >
      <MenuItem onSelect={() => pause(inHours(1))}>{t('recording.pauseHour')}</MenuItem>
      <MenuItem onSelect={() => pause(inHours(3))}>{t('recording.pauseHours')}</MenuItem>
      <MenuItem onSelect={() => pause(tomorrow())}>{t('recording.pauseTomorrow')}</MenuItem>
    </Menu>
  );
}
