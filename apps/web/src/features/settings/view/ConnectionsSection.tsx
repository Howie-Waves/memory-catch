import type { ConnectedExtension, Settings } from '@memory-catch/contract';
import { relativeTime } from '@memory-catch/client';
import { useExtensions } from '../model/useSettings';
import { useBridge } from '../../../shared/bridge/BridgeProvider';
import { ExtensionGuide } from '../../system/view/ExtensionGuide';
import { Badge, Button, CopyButton, useAsk, useToast } from '../../../shared/ui';
import { useI18n } from '../../../shared/i18n';
import { Code, Group, Row } from './parts';

function ExtensionRow({ extension }: { extension: ConnectedExtension }) {
  const { t, locale } = useI18n();
  const toast = useToast();
  const { confirm } = useAsk();
  const { answer, forget } = useExtensions();
  const onError = (e: Error) => toast.error(e.message);
  const respond = (allow: boolean) => answer.mutate({ id: extension.id, allow }, { onError });
  const { state } = extension;
  return (
    <Row
      label={
        <span className="inline-flex flex-wrap items-center gap-2">
          {extension.browser ?? t('connections.unknownBrowser')}
          <Badge tone={state === 'allowed' ? 'success' : state === 'waiting' ? 'warning' : 'neutral'}>{t(`connections.state.${state}`)}</Badge>
        </span>
      }
      hint={
        extension.outdated
          ? t('connections.outdated')
          : extension.lastSeenAt
            ? t('connections.lastSeen', { when: relativeTime(extension.lastSeenAt, Date.now(), locale) })
            : t('connections.since', { when: relativeTime(extension.since, Date.now(), locale) })
      }
    >
      <div className="flex gap-2">
        {state !== 'allowed' && !extension.outdated && (
          <Button size="sm" variant={state === 'waiting' ? 'primary' : 'secondary'} onClick={() => respond(true)}>
            {t('connections.allow')}
          </Button>
        )}
        {state === 'waiting' && (
          <Button size="sm" onClick={() => respond(false)}>
            {t('connections.block')}
          </Button>
        )}
        {state !== 'waiting' && (
          <Button
            size="sm"
            variant="ghost"
            onClick={async () => {
              if (state === 'allowed' && !(await confirm({ title: t('connections.forgetTitle'), body: t('connections.forgetBody'), action: t('connections.forget'), danger: true }))) return;
              forget.mutate(extension.id, { onError });
            }}
          >
            {t('connections.forget')}
          </Button>
        )}
      </div>
    </Row>
  );
}

export function ConnectionsSection({ settings }: { settings: Settings }) {
  const { t } = useI18n();
  const { extensions } = useExtensions();
  const { available, checked } = useBridge();
  const { mcpUrl } = settings.runtime;
  const command = `claude mcp add --transport http memory-catch ${mcpUrl}`;
  const config = JSON.stringify({ mcpServers: { 'memory-catch': { type: 'http', url: mcpUrl } } }, null, 2);
  return (
    <>
      <Group title={t('connections.extensions')} description={t('connections.extensionsDesc')}>
        {extensions.map((extension) => (
          <ExtensionRow key={extension.id} extension={extension} />
        ))}
        {!extensions.length && <Row label={t('connections.none')} hint={t('connections.noneHint')} />}
        {checked && !available && (
          <Row below label={t('extension.missing')}>
            <ExtensionGuide />
          </Row>
        )}
      </Group>
      {mcpUrl && (
        <Group title={t('connections.mcp')} description={t('connections.mcpDesc')}>
          <Row below label="Claude Code" hint={t('connections.mcpCommand')}>
            <div className="flex items-start gap-1">
              <Code className="py-1.5 leading-relaxed">{command}</Code>
              <CopyButton text={command} label={t('common.copy')} />
            </div>
          </Row>
          <Row below label={t('connections.mcpOther')} hint={t('connections.mcpOtherHint')}>
            <div className="flex items-start gap-1">
              <pre className="mc-scroll overflow-x-auto rounded-sm bg-surface-3/70 px-3 py-2 font-mono text-xs leading-relaxed">{config}</pre>
              <CopyButton text={config} label={t('common.copy')} />
            </div>
          </Row>
          <Row label={t('connections.mcpWhat')} hint={t('connections.mcpWhatHint')} />
        </Group>
      )}
    </>
  );
}
