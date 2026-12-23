import { Download, Trash2 } from 'lucide-react';
import type { Backup, Settings } from '@memory-catch/contract';
import { formatBytes, relativeTime } from '@memory-catch/client';
import { useBackups, useMaintenance } from '../model/useSettings';
import { Button, buttonClass, useAsk, useToast } from '../../../shared/ui';
import { useI18n } from '../../../shared/i18n';
import { ImportCard } from './ImportCard';
import { Code, Group, Row } from './parts';

function BackupList() {
  const { t, locale } = useI18n();
  const toast = useToast();
  const { confirm } = useAsk();
  const { list, create, restore } = useBackups();
  const when = (backup: Backup) => new Date(backup.createdAt).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' });
  const onRestore = async (backup: Backup) => {
    if (!(await confirm({ title: t('backup.restoreTitle', { when: when(backup) }), body: t('backup.restoreBody'), action: t('backup.restore'), danger: true }))) return;
    restore.mutate(backup.name, { onSuccess: () => toast.success(t('backup.restored', { when: when(backup) })), onError: (e) => toast.error(e.message) });
  };
  return (
    <>
      <Row label={t('backup.now')} hint={list.data && <Code>{list.data.dir}</Code>}>
        <Button loading={create.isPending} onClick={() => create.mutate(undefined, { onSuccess: () => toast.success(t('backup.created')), onError: (e) => toast.error(e.message) })}>
          {t('backup.create')}
        </Button>
      </Row>
      {list.data?.backups.length ? (
        <ul className="px-5 py-2">
          {list.data.backups.map((backup) => (
            <li key={backup.name} className="flex items-center gap-3 py-1.5 text-sm">
              <span className="min-w-0 flex-1 truncate">
                {when(backup)} <span className="text-xs text-subtle">{relativeTime(backup.createdAt, Date.now(), locale)}</span>
              </span>
              <span className="text-xs text-subtle tabular-nums">{formatBytes(backup.bytes)}</span>
              <Button size="sm" variant="ghost" loading={restore.isPending && restore.variables === backup.name} onClick={() => void onRestore(backup)}>
                {t('backup.restore')}
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <Row hint={null} label={<span className="font-normal text-muted">{t('backup.none')}</span>} />
      )}
    </>
  );
}

export function DataSection({ settings }: { settings: Settings }) {
  const { t } = useI18n();
  const toast = useToast();
  const { confirm } = useAsk();
  const { wipe, exportUrl } = useMaintenance();
  const onWipe = async () => {
    if (!(await confirm({ title: t('settings.data.wipe'), body: t('settings.data.wipeBody'), action: t('settings.data.wipe'), danger: true, typeToConfirm: t('settings.data.wipeWord') }))) return;
    wipe.mutate(undefined, { onSuccess: () => toast.success(t('settings.data.wiped')), onError: (e) => toast.error(e.message) });
  };
  return (
    <>
      <Group title={t('import.title')} description={t('import.desc')}>
        <Row below>
          <ImportCard />
        </Row>
      </Group>
      <Group title={t('backup.title')} description={t('backup.desc')}>
        <BackupList />
      </Group>
      <Group title={t('settings.section.data')}>
        <Row label={t('settings.data.export')} hint={t('settings.data.exportHint')}>
          <a href={exportUrl} download className={buttonClass()}>
            <Download size={15} />
            {t('settings.data.exportAction')}
          </a>
        </Row>
        <Row label={t('settings.data.dir')} hint={<Code>{settings.runtime.dataDir}</Code>} />
        <Row label={t('settings.data.wipe')} hint={t('settings.data.wipeHint')}>
          <Button variant="danger" icon={<Trash2 size={15} />} loading={wipe.isPending} onClick={() => void onWipe()}>
            {t('settings.data.wipe')}
          </Button>
        </Row>
      </Group>
    </>
  );
}
