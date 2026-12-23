import type { OutputLanguage, Settings } from '@memory-catch/contract';
import { useMaintenance } from '../model/useSettings';
import { Button, Select, useToast } from '../../../shared/ui';
import { useT } from '../../../shared/i18n';
import { EndpointForm } from './EndpointForm';
import { Group, Row, SwitchRow } from './parts';
import { UsageTable } from './UsageTable';
import { useSave } from './useSave';

export function ModelsSection({ settings }: { settings: Settings }) {
  const t = useT();
  const toast = useToast();
  const { save, saving } = useSave();
  const { reprocessAll } = useMaintenance();
  const { llm } = settings;
  return (
    <>
      {settings.runtime.fakeLlm && <p className="rounded-md bg-warning-soft px-3.5 py-2.5 text-[13px] text-warning">{t('settings.demo')}</p>}
      <Group title={t('settings.chatModel')} description={t('settings.chatModel.desc')}>
        <Row below>
          <EndpointForm slot="chat" value={llm.chat} saving={saving} onSave={(chat) => save({ llm: { chat } })} onClear={() => save({ llm: { chat: null } })} />
        </Row>
      </Group>
      <Group title={t('settings.backgroundModel')} description={t('settings.backgroundModel.desc')}>
        <SwitchRow label={t('settings.backgroundUsesChat')} checked={llm.backgroundUsesChat} onChange={(on) => save({ llm: { backgroundUsesChat: on } })} />
        {!llm.backgroundUsesChat && (
          <Row below>
            <EndpointForm slot="background" value={llm.background} saving={saving} onSave={(background) => save({ llm: { background } })} />
          </Row>
        )}
        <Row label={t('settings.outputLanguage')} hint={t('settings.outputLanguage.hint')}>
          <Select className="w-36" aria-label={t('settings.outputLanguage')} value={llm.outputLanguage} onChange={(e) => save({ llm: { outputLanguage: e.target.value as OutputLanguage } })}>
            <option value="zh">中文</option>
            <option value="en">English</option>
          </Select>
        </Row>
        <SwitchRow
          label={t('settings.understandAuto')}
          hint={t('settings.understandAuto.hint')}
          checked={settings.capture.understandAuto}
          onChange={(on) => save({ capture: { understandAuto: on } })}
        />
        <Row label={t('settings.reprocessAll')} hint={t('settings.reprocessAll.hint')}>
          <Button
            loading={reprocessAll.isPending}
            onClick={() => reprocessAll.mutate(undefined, { onSuccess: (r) => toast.success(t('settings.reprocessQueued', { n: r.queued })), onError: (e) => toast.error(e.message) })}
          >
            {t('settings.reprocessAction')}
          </Button>
        </Row>
      </Group>
      <Group title={t('settings.usage')} description={t('settings.usage.desc')}>
        <Row>
          <UsageTable />
        </Row>
      </Group>
    </>
  );
}
