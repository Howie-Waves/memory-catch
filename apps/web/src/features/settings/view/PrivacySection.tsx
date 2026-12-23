import { useEffect, useState, type FormEvent } from 'react';
import { normalizeDomain } from '@memory-catch/contract/rules';
import type { Settings } from '@memory-catch/contract';
import { Button, Chip, Input, Tabs, useToast } from '../../../shared/ui';
import { useI18n } from '../../../shared/i18n';
import { useRecording } from '../../system/model/useSystem';
import { PauseMenu } from '../../system/view/PauseMenu';
import { Group, Row, SwitchRow } from './parts';
import { useSave } from './useSave';

function ExcludedSites({ domains, onChange }: { domains: string[]; onChange: (domains: string[]) => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const [text, setText] = useState('');
  const add = (e: FormEvent) => {
    e.preventDefault();
    const typed = text
      .split(/[\s,，;；]+/)
      .map(normalizeDomain)
      .filter(Boolean);
    const wrong = typed.find((domain) => !/^[^\s.]+(\.[^\s.]+)+$/.test(domain));
    if (wrong) return toast.error(t('settings.privacy.badSite', { site: wrong }));
    const next = [...new Set([...domains, ...typed])];
    setText('');
    if (next.length !== domains.length) onChange(next);
  };
  return (
    <>
      <form onSubmit={add} className="flex max-w-md gap-2">
        <Input value={text} onChange={(e) => setText(e.target.value)} placeholder="bank.com" aria-label={t('settings.privacy.addSite')} spellCheck={false} />
        <Button type="submit" disabled={!text.trim()}>
          {t('common.add')}
        </Button>
      </form>
      <div className="flex flex-wrap gap-1.5">
        {domains.map((domain) => (
          <Chip key={domain} onRemove={() => onChange(domains.filter((entry) => entry !== domain))} removeLabel={t('settings.privacy.removeSite', { site: domain })}>
            {domain}
          </Chip>
        ))}
      </div>
    </>
  );
}

export function PrivacySection({ settings }: { settings: Settings }) {
  const { t, locale } = useI18n();
  const { save } = useSave();
  const recording = useRecording();
  const { capture, security } = settings;
  const [dwell, setDwell] = useState(String(capture.dwellSeconds));
  useEffect(() => setDwell(String(capture.dwellSeconds)), [capture.dwellSeconds]);
  const saveDwell = () => {
    const seconds = Math.min(600, Math.max(3, Math.round(Number(dwell)) || capture.dwellSeconds));
    setDwell(String(seconds));
    if (seconds !== capture.dwellSeconds) save({ capture: { dwellSeconds: seconds } });
  };
  return (
    <>
      <Group title={t('settings.remember')} description={t('settings.remember.desc')}>
        <SwitchRow label={t('settings.remember.auto')} hint={t('settings.remember.autoHint')} checked={capture.autoRemember} onChange={(on) => save({ capture: { autoRemember: on } })} />
        {capture.autoRemember && (
          <Row label={t('settings.remember.dwell')} hint={t('settings.remember.dwellHint')}>
            <span className="flex items-center gap-2 text-sm text-muted">
              <Input
                type="number"
                min={3}
                max={600}
                value={dwell}
                onChange={(e) => setDwell(e.target.value)}
                onBlur={saveDwell}
                onKeyDown={(e) => e.key === 'Enter' && saveDwell()}
                className="w-20 text-right tabular-nums"
                aria-label={t('settings.remember.dwell')}
              />
              {t('settings.remember.seconds')}
            </span>
          </Row>
        )}
        <SwitchRow label={t('settings.remember.history')} hint={t('settings.remember.historyHint')} checked={capture.syncHistory} onChange={(on) => save({ capture: { syncHistory: on } })} />
        <Row
          label={t('settings.privacy.pause')}
          hint={recording.until ? t('settings.privacy.pausedUntil', { when: new Date(recording.until).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' }) }) : t('settings.privacy.pauseHint')}
        >
          {recording.state === 'paused' ? <Button onClick={() => void recording.resume()}>{t('recording.resume')}</Button> : <PauseMenu />}
        </Row>
        <Row below label={t('settings.privacy.excluded')} hint={t('settings.privacy.excludedHint')}>
          <ExcludedSites domains={capture.excludedDomains} onChange={(excludedDomains) => save({ capture: { excludedDomains } })} />
        </Row>
      </Group>
      <Group title={t('settings.privacy.keys')} description={t('settings.privacy.keysDesc')}>
        <Row label={t('settings.privacy.keyStorage')} hint={t(security.keychainAvailable ? 'settings.privacy.keyStorageHint' : 'settings.privacy.noKeychain')}>
          {security.keychainAvailable && (
            <Tabs
              label={t('settings.privacy.keyStorage')}
              value={security.keyStorage}
              onChange={(keyStorage) => save({ security: { keyStorage } })}
              options={[
                { value: 'database', label: t('settings.privacy.database') },
                { value: 'keychain', label: t('settings.privacy.keychain') },
              ]}
            />
          )}
        </Row>
      </Group>
    </>
  );
}
