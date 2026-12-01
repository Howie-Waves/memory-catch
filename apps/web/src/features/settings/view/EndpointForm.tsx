import { useEffect, useId, useMemo, useState } from 'react';
import { CheckCircle2, Download, PlugZap, XCircle } from 'lucide-react';
import { PROVIDER_PRESETS, findPreset, type EndpointInput, type EndpointPublic, type LlmSlot, type ProviderFormat } from '@memory-catch/contract';
import { useListModels, useTestLlm } from '../model/useSettings';
import { Button, Field, Input, Select, Tabs } from '../../../shared/ui';
import { useT } from '../../../shared/i18n';

function initialState(value: EndpointPublic | null) {
  const preset = value?.preset && findPreset(value.preset) ? value.preset : value ? 'custom' : 'stepfun';
  const p = findPreset(preset)!;
  const format: ProviderFormat = value?.format ?? (p.baseUrls.openai !== undefined ? 'openai' : 'anthropic');
  return {
    preset,
    format,
    baseUrl: value?.baseUrl ?? p.baseUrls[format] ?? '',
    model: value?.model ?? p.suggestedModels[0] ?? '',
  };
}

/** Provider endpoint editor: preset → format → URL / key / model, with "fetch models" and "test connection". */
export function EndpointForm({
  slot,
  value,
  saving,
  onSave,
  onClear,
}: {
  slot: LlmSlot;
  value: EndpointPublic | null;
  saving: boolean;
  onSave: (input: EndpointInput) => void;
  onClear?: () => void;
}) {
  const t = useT();
  const listId = useId();
  const [state, setState] = useState(() => initialState(value));
  const [apiKey, setApiKey] = useState('');
  const test = useTestLlm();
  const models = useListModels();
  useEffect(() => {
    setState(initialState(value));
    setApiKey('');
  }, [value]);

  const preset = findPreset(state.preset) ?? findPreset('custom')!;
  const formats = (['openai', 'anthropic'] as const).filter((f) => preset.id === 'custom' || preset.baseUrls[f] !== undefined);
  const suggestions = useMemo(() => [...new Set([...(models.data?.models ?? []), ...preset.suggestedModels])], [models.data, preset]);
  const keyForCalls = apiKey.trim() ? apiKey.trim() : undefined;
  const valid = /^https?:\/\//.test(state.baseUrl) && state.model.trim().length > 0;

  const choosePreset = (id: string) => {
    const next = findPreset(id)!;
    const format = next.baseUrls[state.format] !== undefined ? state.format : next.baseUrls.openai !== undefined ? 'openai' : 'anthropic';
    setState({ preset: id, format, baseUrl: next.baseUrls[format] ?? '', model: next.suggestedModels[0] ?? '' });
    models.reset();
    test.reset();
  };
  const chooseFormat = (format: ProviderFormat) => {
    setState((s) => ({ ...s, format, baseUrl: preset.baseUrls[format] || s.baseUrl }));
    test.reset();
  };
  const endpoint = (): EndpointInput => ({
    format: state.format,
    baseUrl: state.baseUrl.trim(),
    model: state.model.trim(),
    preset: state.preset,
    ...(keyForCalls ? { apiKey: keyForCalls } : {}),
  });

  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t('settings.provider')}>
          <Select value={state.preset} onChange={(e) => choosePreset(e.target.value)}>
            {PROVIDER_PRESETS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t('settings.format')}>
          <Tabs<ProviderFormat>
            className="self-start"
            value={state.format}
            onChange={chooseFormat}
            options={formats.map((f) => ({ value: f, label: t(f === 'openai' ? 'settings.format.openai' : 'settings.format.anthropic') }))}
          />
        </Field>
      </div>
      {preset.note && <p className="-mt-2 text-xs text-muted">{preset.note}</p>}
      <Field label={t('settings.baseUrl')}>
        <Input value={state.baseUrl} onChange={(e) => setState((s) => ({ ...s, baseUrl: e.target.value }))} placeholder="https://…" spellCheck={false} />
      </Field>
      <Field label={t('settings.apiKey')} hint={value?.hasKey ? t('settings.apiKey.saved', { hint: value.apiKeyHint ?? '' }) : undefined}>
        <Input
          type="password"
          autoComplete="off"
          value={apiKey}
          onChange={(e) => setApiKey(e.target.value)}
          placeholder={value?.hasKey ? '••••••••' : (preset.keyPlaceholder ?? 'sk-…')}
        />
      </Field>
      <Field label={t('settings.model')}>
        <div className="flex gap-2">
          <Input list={listId} value={state.model} onChange={(e) => setState((s) => ({ ...s, model: e.target.value }))} spellCheck={false} />
          <datalist id={listId}>
            {suggestions.map((m) => (
              <option key={m} value={m} />
            ))}
          </datalist>
          <Button
            icon={<Download size={14} />}
            loading={models.isPending}
            disabled={!/^https?:\/\//.test(state.baseUrl)}
            onClick={() => models.mutate({ format: state.format, baseUrl: state.baseUrl.trim(), apiKey: keyForCalls, slot })}
          >
            {t('settings.fetchModels')}
          </Button>
        </div>
      </Field>
      {models.isError && <p className="-mt-2 text-xs text-danger">{models.error.message}</p>}
      {models.data && <p className="-mt-2 text-xs text-muted">{models.data.models.length} models</p>}

      <div className="flex flex-wrap items-center gap-2">
        <Button variant="primary" loading={saving} disabled={!valid} onClick={() => onSave(endpoint())}>
          {t('settings.save')}
        </Button>
        <Button icon={<PlugZap size={14} />} loading={test.isPending} disabled={!valid} onClick={() => test.mutate({ endpoint: endpoint(), slot })}>
          {t('settings.test')}
        </Button>
        {onClear && value && (
          <Button variant="ghost" onClick={onClear}>
            {t('settings.clear')}
          </Button>
        )}
        {test.data?.ok && (
          <span className="inline-flex items-center gap-1 text-[13px] text-success">
            <CheckCircle2 size={14} />
            {t('settings.testOk', { ms: test.data.latencyMs })}
          </span>
        )}
      </div>
      {test.data && !test.data.ok && (
        <p className="flex items-start gap-1.5 text-[13px] break-words text-danger">
          <XCircle size={14} className="mt-0.5 shrink-0" />
          {test.data.error?.message}
        </p>
      )}
    </div>
  );
}
