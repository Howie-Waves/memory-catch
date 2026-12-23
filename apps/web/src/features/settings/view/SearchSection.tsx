import { useEffect, useState } from 'react';
import type { EmbeddingMode, Settings } from '@memory-catch/contract';
import { useMaintenance } from '../model/useSettings';
import { useHealth } from '../../system/model/useSystem';
import { Badge, Button, Field, Input, useToast } from '../../../shared/ui';
import { useT } from '../../../shared/i18n';
import { Group, Row } from './parts';
import { useSave } from './useSave';

const MODES = ['local', 'openai', 'off'] as const satisfies readonly EmbeddingMode[];

export function SearchSection({ settings }: { settings: Settings }) {
  const t = useT();
  const toast = useToast();
  const { save, saving } = useSave();
  const { reindex } = useMaintenance();
  const status = useHealth().data?.embedder;
  const { embedding } = settings;
  const [mode, setMode] = useState(embedding.mode);
  const [localModel, setLocalModel] = useState(embedding.localModel);
  const [remote, setRemote] = useState({ baseUrl: '', model: '', apiKey: '' });
  useEffect(() => {
    setMode(embedding.mode);
    setLocalModel(embedding.localModel);
    setRemote({ baseUrl: embedding.openai?.baseUrl ?? 'https://api.siliconflow.cn/v1', model: embedding.openai?.model ?? 'BAAI/bge-m3', apiKey: '' });
  }, [embedding]);

  const submit = () =>
    save({
      embedding: {
        mode,
        localModel: localModel.trim() || undefined,
        ...(mode === 'openai' ? { openai: { baseUrl: remote.baseUrl.trim(), model: remote.model.trim(), ...(remote.apiKey.trim() ? { apiKey: remote.apiKey.trim() } : {}) } } : {}),
      },
    });

  return (
    <Group title={t('settings.embedding')} description={t('settings.embedding.desc')}>
      <Row below>
        <div role="radiogroup" aria-label={t('settings.embedding')} className="flex flex-col gap-3">
          {MODES.map((value) => (
            <label key={value} className="flex cursor-pointer items-start gap-2.5 text-sm">
              <input type="radio" name="embedding-mode" className="mt-1 accent-[var(--mc-ink)]" checked={mode === value} onChange={() => setMode(value)} />
              <span>
                <span className="font-medium">{t(`settings.embedding.${value}`)}</span>
                <span className="block text-[13px] text-muted">{t(`settings.embedding.${value}.hint`)}</span>
              </span>
            </label>
          ))}
        </div>
        {mode === 'local' && (
          <Field label={t('settings.model')} className="max-w-md">
            <Input value={localModel} onChange={(e) => setLocalModel(e.target.value)} spellCheck={false} />
          </Field>
        )}
        {mode === 'openai' && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t('settings.baseUrl')} className="sm:col-span-2">
              <Input value={remote.baseUrl} onChange={(e) => setRemote((s) => ({ ...s, baseUrl: e.target.value }))} spellCheck={false} />
            </Field>
            <Field label={t('settings.model')}>
              <Input value={remote.model} onChange={(e) => setRemote((s) => ({ ...s, model: e.target.value }))} spellCheck={false} />
            </Field>
            <Field label={t('settings.apiKey')} hint={embedding.openai?.hasKey ? t('settings.apiKey.saved', { hint: embedding.openai.apiKeyHint ?? '' }) : undefined}>
              <Input type="password" autoComplete="off" value={remote.apiKey} onChange={(e) => setRemote((s) => ({ ...s, apiKey: e.target.value }))} />
            </Field>
          </div>
        )}
        <div>
          <Button variant="primary" loading={saving} onClick={submit}>
            {t('common.save')}
          </Button>
        </div>
      </Row>
      {status && (
        <Row
          label={
            <span className="inline-flex items-center gap-2">
              {t('settings.embedding.status')}
              <Badge tone={status.state === 'ready' ? 'success' : status.state === 'error' ? 'warning' : 'neutral'}>
                {t(`embedder.${status.state}`)}
                {status.progress !== null && ` ${Math.round(status.progress * 100)}%`}
              </Badge>
            </span>
          }
          hint={status.message ?? t('settings.embedding.reindexHint')}
        >
          <Button
            loading={reindex.isPending}
            disabled={embedding.mode === 'off'}
            onClick={() => reindex.mutate(undefined, { onSuccess: (r) => toast.success(t('settings.embedding.reindexed', { n: r.queued })), onError: (e) => toast.error(e.message) })}
          >
            {t('settings.embedding.reindex')}
          </Button>
        </Row>
      )}
    </Group>
  );
}
