import { FileJson } from 'lucide-react';
import type { Settings } from '@memory-catch/contract';
import { useMaintenance } from '../model/useSettings';
import { Kbd } from '../../../shared/ui';
import { useT } from '../../../shared/i18n';
import { BROWSER_KEYS } from '../../../shared/lib/hotkeys';
import { Group, Row } from './parts';

export function AboutSection({ settings }: { settings: Settings }) {
  const t = useT();
  const { openApiUrl } = useMaintenance();
  return (
    <>
      <Group title="Memory-Catch" description={t('app.tagline')}>
        <Row label={t('settings.about.version')}>
          <span className="text-sm text-muted tabular-nums">{settings.runtime.version}</span>
        </Row>
        <Row label={t('settings.about.api')} hint={t('settings.about.apiHint')}>
          <a href={openApiUrl} target="_blank" rel="noreferrer" className="mc-link inline-flex items-center gap-1.5 text-sm">
            <FileJson size={14} />
            OpenAPI
          </a>
        </Row>
      </Group>
      <Group title={t('settings.about.shortcuts')} description={t('settings.about.shortcutsDesc')}>
        {BROWSER_KEYS.map(([key, label]) => (
          <Row key={key} label={<span className="font-normal">{t(label)}</span>}>
            <span className="flex gap-1">
              <Kbd>Alt</Kbd>
              <Kbd>Shift</Kbd>
              <Kbd>{key}</Kbd>
            </span>
          </Row>
        ))}
        <Row label={<span className="font-normal">{t('settings.about.addressBar')}</span>} hint={t('settings.about.addressBarHint')}>
          <span className="flex gap-1">
            <Kbd>mc</Kbd>
            <Kbd>Space</Kbd>
          </span>
        </Row>
      </Group>
    </>
  );
}
