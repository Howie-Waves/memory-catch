import { useEffect, useState, type ReactNode } from 'react';
import { Database, Download, Eye, FileJson, Info, Palette, Search, Sparkles, Trash2 } from 'lucide-react';
import type { EmbeddingMode, OutputLanguage } from '@memory-catch/contract';
import { useMaintenance, useSettings, useUpdateSettings } from '../model/useSettings';
import { useHealth } from '../../system/model/useSystem';
import { useBridge } from '../../../shared/bridge/BridgeProvider';
import { Button, Card, Dialog, Field, Input, Kbd, Select, Skeleton, Switch, Textarea, useToast } from '../../../shared/ui';
import { useI18n } from '../../../shared/i18n';
import { applyTheme, loadTheme, type ThemePreference } from '../../../shared/lib/theme';
import { EndpointForm } from './EndpointForm';
import { UsageTable } from './UsageTable';

function Section({ icon, title, description, children }: { icon: ReactNode; title: string; description?: string; children: ReactNode }) {
  return (
    <Card className="p-6">
      <div className="mb-5 flex items-start gap-3">
        <span className="mt-0.5 text-accent">{icon}</span>
        <div>
          <h2 className="text-base font-semibold">{title}</h2>
          {description && <p className="mt-0.5 text-[13px] text-muted">{description}</p>}
        </div>
      </div>
      {children}
    </Card>
  );
}

function EmbeddingSection() {
  const { t } = useI18n();
  const toast = useToast();
  const { data: settings } = useSettings();
  const health = useHealth();
  const update = useUpdateSettings();
  const { reindex } = useMaintenance();
  const [mode, setMode] = useState<EmbeddingMode>('local');
  const [localModel, setLocalModel] = useState('');
  const [openai, setOpenai] = useState({ baseUrl: '', model: '', apiKey: '' });
  useEffect(() => {
    if (!settings) return;
    setMode(settings.embedding.mode);
    setLocalModel(settings.embedding.localModel);
    setOpenai({ baseUrl: settings.embedding.openai?.baseUrl ?? 'https://api.siliconflow.cn/v1', model: settings.embedding.openai?.model ?? 'BAAI/bge-m3', apiKey: '' });
  }, [settings]);
  if (!settings) return null;
  const status = health.data?.embedder;

  const save = () =>
    update.mutate(
      {
        embedding: {
          mode,
          localModel: localModel.trim() || undefined,
          ...(mode === 'openai' ? { openai: { baseUrl: openai.baseUrl.trim(), model: openai.model.trim(), ...(openai.apiKey.trim() ? { apiKey: openai.apiKey.trim() } : {}) } } : {}),
        },
      },
      { onSuccess: () => toast.success(t('settings.saved')), onError: (e) => toast.error(e.message) },
    );

  return (
    <Section icon={<Search size={18} />} title={t('settings.embedding')} description={t('settings.embedding.desc')}>
      <div className="flex flex-col gap-3">
        {(['local', 'openai', 'off'] as const).map((value) => (
          <label key={value} className="flex cursor-pointer items-start gap-2.5 text-sm">
            <input type="radio" name="embedding-mode" className="mt-1 accent-[var(--mc-accent)]" checked={mode === value} onChange={() => setMode(value)} />
            {t(`settings.embedding.${value}`)}
          </label>
        ))}
        {mode === 'local' && (
          <Field label={t('settings.model')}>
            <Input value={localModel} onChange={(e) => setLocalModel(e.target.value)} spellCheck={false} />
          </Field>
        )}
        {mode === 'openai' && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t('settings.baseUrl')} className="sm:col-span-2">
              <Input value={openai.baseUrl} onChange={(e) => setOpenai((s) => ({ ...s, baseUrl: e.target.value }))} spellCheck={false} />
            </Field>
            <Field label={t('settings.model')}>
              <Input value={openai.model} onChange={(e) => setOpenai((s) => ({ ...s, model: e.target.value }))} spellCheck={false} />
            </Field>
            <Field label={t('settings.apiKey')} hint={settings.embedding.openai?.hasKey ? t('settings.apiKey.saved', { hint: settings.embedding.openai.apiKeyHint ?? '' }) : undefined}>
              <Input type="password" autoComplete="off" value={openai.apiKey} onChange={(e) => setOpenai((s) => ({ ...s, apiKey: e.target.value }))} />
            </Field>
          </div>
        )}
        {status && (
          <p className="text-[13px] text-muted">
            {t('settings.embedding.status')}：{status.mode} · {status.state}
            {status.progress !== null && ` · ${Math.round(status.progress * 100)}%`}
            {status.message && ` · ${status.message}`}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" loading={update.isPending} onClick={save}>
            {t('settings.save')}
          </Button>
          <Button
            loading={reindex.isPending}
            onClick={() => reindex.mutate(undefined, { onSuccess: (r) => toast.success(t('settings.embedding.reindexed', { n: r.queued })) })}
          >
            {t('settings.embedding.reindex')}
          </Button>
        </div>
      </div>
    </Section>
  );
}

function RememberSection() {
  const { t } = useI18n();
  const toast = useToast();
  const { data: settings } = useSettings();
  const update = useUpdateSettings();
  const [domains, setDomains] = useState('');
  const [dwell, setDwell] = useState('20');
  useEffect(() => {
    if (!settings) return;
    setDomains(settings.capture.excludedDomains.join('\n'));
    setDwell(String(settings.capture.dwellSeconds));
  }, [settings]);
  if (!settings) return null;
  const capture = settings.capture;
  const saved = { onSuccess: () => toast.success(t('settings.saved')), onError: (e: Error) => toast.error(e.message) };
  const set = (patch: Partial<typeof capture>) => update.mutate({ capture: patch }, saved);
  return (
    <Section icon={<Eye size={18} />} title={t('settings.remember')} description={t('settings.remember.desc')}>
      <div className="flex flex-col gap-4">
        <Switch checked={capture.autoRemember} onChange={(on) => set({ autoRemember: on })} label={t('settings.remember.auto')} />
        {capture.autoRemember && (
          <div className="ml-11 flex items-center gap-2 text-[13px] text-muted">
            {t('settings.remember.dwellBefore')}
            <Input
              type="number"
              min={3}
              max={600}
              value={dwell}
              onChange={(e) => setDwell(e.target.value)}
              onBlur={() => {
                const n = Math.round(Number(dwell));
                if (Number.isFinite(n) && n >= 3 && n <= 600 && n !== capture.dwellSeconds) set({ dwellSeconds: n });
              }}
              className="w-20"
              aria-label={t('settings.remember.dwellBefore')}
            />
            {t('settings.remember.dwellAfter')}
          </div>
        )}
        <Switch checked={capture.syncHistory} onChange={(on) => set({ syncHistory: on })} label={t('settings.remember.history')} />
        <Switch checked={capture.understandAuto} onChange={(on) => set({ understandAuto: on })} label={t('settings.remember.understand')} />
        <Field label={t('settings.remember.excluded')} hint={t('settings.remember.excludedHint')}>
          <Textarea
            rows={4}
            value={domains}
            onChange={(e) => setDomains(e.target.value)}
            spellCheck={false}
            className="font-mono text-xs"
          />
        </Field>
        <div>
          <Button
            loading={update.isPending}
            onClick={() => set({ excludedDomains: domains.split(/[\s,，]+/).map((d) => d.trim()).filter(Boolean) })}
          >
            {t('settings.remember.saveExcluded')}
          </Button>
        </div>
      </div>
    </Section>
  );
}

function DataSection() {
  const { t } = useI18n();
  const toast = useToast();
  const { data: settings } = useSettings();
  const { wipe, exportUrl } = useMaintenance();
  const [open, setOpen] = useState(false);
  const [confirmText, setConfirmText] = useState('');
  return (
    <Section icon={<Database size={18} />} title={t('settings.data')}>
      <div className="flex flex-col gap-4">
        <p className="text-[13px] text-muted">
          {t('settings.data.dir')}：<code className="rounded bg-surface-2 px-1.5 py-0.5 font-mono text-xs">{settings?.runtime.dataDir}</code>
        </p>
        <div className="flex flex-wrap gap-2">
          <a href={exportUrl} download className="inline-flex">
            <Button icon={<Download size={15} />}>{t('settings.data.export')}</Button>
          </a>
          <Button variant="danger" icon={<Trash2 size={15} />} onClick={() => setOpen(true)}>
            {t('settings.data.wipe')}
          </Button>
        </div>
      </div>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title={t('settings.data.wipe')}
        footer={
          <>
            <Button onClick={() => setOpen(false)}>{t('common.cancel')}</Button>
            <Button
              variant="danger"
              disabled={confirmText !== 'WIPE'}
              loading={wipe.isPending}
              onClick={() =>
                wipe.mutate(undefined, {
                  onSuccess: () => {
                    setOpen(false);
                    setConfirmText('');
                    toast.success(t('settings.data.wiped'));
                  },
                })
              }
            >
              {t('settings.data.wipe')}
            </Button>
          </>
        }
      >
        <p className="mb-3">{t('settings.data.wipeConfirm')}</p>
        <Input value={confirmText} onChange={(e) => setConfirmText(e.target.value)} placeholder="WIPE" aria-label="WIPE" />
      </Dialog>
    </Section>
  );
}

function AppearanceSection() {
  const { t, locale, setLocale } = useI18n();
  const [theme, setTheme] = useState<ThemePreference>(loadTheme);
  return (
    <Section icon={<Palette size={18} />} title={t('settings.theme')}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t('settings.language')}>
          <Select value={locale} onChange={(e) => setLocale(e.target.value as 'zh-CN' | 'en')}>
            <option value="zh-CN">简体中文</option>
            <option value="en">English</option>
          </Select>
        </Field>
        <Field label={t('settings.theme')}>
          <Select
            value={theme}
            onChange={(e) => {
              const next = e.target.value as ThemePreference;
              setTheme(next);
              applyTheme(next);
            }}
          >
            <option value="system">{t('settings.theme.system')}</option>
            <option value="light">{t('settings.theme.light')}</option>
            <option value="dark">{t('settings.theme.dark')}</option>
          </Select>
        </Field>
      </div>
    </Section>
  );
}

export function SettingsPage() {
  const { t } = useI18n();
  const toast = useToast();
  const { data: settings, isLoading } = useSettings();
  const update = useUpdateSettings();
  const { reprocessAll, openApiUrl } = useMaintenance();
  const { available, checked } = useBridge();
  if (isLoading || !settings) return <div className="mx-auto max-w-3xl p-8"><Skeleton className="h-96" /></div>;

  const saved = { onSuccess: () => toast.success(t('settings.saved')), onError: (e: Error) => toast.error(e.message) };

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-6 py-8">
      <h1 className="text-xl font-semibold">{t('settings.title')}</h1>
      {settings.runtime.fakeLlm && <p className="rounded-md bg-warning-soft px-3 py-2 text-[13px] text-warning">{t('settings.demo')}</p>}

      <Section icon={<Sparkles size={18} />} title={t('settings.models')} description={t('settings.models.desc')}>
        <div className="flex flex-col gap-8">
          <div>
            <h3 className="font-medium">{t('settings.chatModel')}</h3>
            <p className="mb-4 text-[13px] text-muted">{t('settings.chatModel.desc')}</p>
            <EndpointForm
              slot="chat"
              value={settings.llm.chat}
              saving={update.isPending}
              onSave={(chat) => update.mutate({ llm: { chat } }, saved)}
              onClear={() => update.mutate({ llm: { chat: null } }, saved)}
            />
          </div>
          <div className="border-t border-border pt-6">
            <h3 className="font-medium">{t('settings.backgroundModel')}</h3>
            <p className="mb-4 text-[13px] text-muted">{t('settings.backgroundModel.desc')}</p>
            <Switch
              checked={settings.llm.backgroundUsesChat}
              onChange={(on) => update.mutate({ llm: { backgroundUsesChat: on } }, saved)}
              label={t('settings.backgroundUsesChat')}
            />
            {!settings.llm.backgroundUsesChat && (
              <div className="mt-4">
                <EndpointForm slot="background" value={settings.llm.background} saving={update.isPending} onSave={(background) => update.mutate({ llm: { background } }, saved)} />
              </div>
            )}
            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              <Field label={t('settings.outputLanguage')}>
                <Select value={settings.llm.outputLanguage} onChange={(e) => update.mutate({ llm: { outputLanguage: e.target.value as OutputLanguage } }, saved)}>
                  <option value="zh">中文</option>
                  <option value="en">English</option>
                </Select>
              </Field>
            </div>
            <Button
              className="mt-4"
              loading={reprocessAll.isPending}
              onClick={() => reprocessAll.mutate(undefined, { onSuccess: (r) => toast.success(t('settings.reprocessQueued', { n: r.queued })) })}
            >
              {t('settings.reprocessAll')}
            </Button>
          </div>
        </div>
        <UsageTable />
      </Section>

      <RememberSection />
      <EmbeddingSection />
      <AppearanceSection />
      <DataSection />

      <Section icon={<Info size={18} />} title={t('settings.about')}>
        <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
          <dt className="text-muted">{t('settings.about.version')}</dt>
          <dd>{settings.runtime.version}</dd>
          <dt className="text-muted">{t('status.extension')}</dt>
          <dd>{checked ? (available ? t('status.installed') : t('status.notInstalled')) : '…'}</dd>
          <dt className="text-muted">{t('settings.about.shortcuts')}</dt>
          <dd className="flex flex-col gap-1">
            <span>
              <Kbd>Alt</Kbd>+<Kbd>Shift</Kbd>+<Kbd>S</Kbd> {t('settings.about.shortcutTab')}
            </span>
            <span>
              <Kbd>Alt</Kbd>+<Kbd>Shift</Kbd>+<Kbd>W</Kbd> {t('settings.about.shortcutWindow')}
            </span>
            <span>
              <Kbd>Alt</Kbd>+<Kbd>Shift</Kbd>+<Kbd>M</Kbd> {t('settings.about.shortcutPanel')}
            </span>
          </dd>
          <dt className="text-muted">API</dt>
          <dd>
            <a href={openApiUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-accent-text hover:underline">
              <FileJson size={14} />
              {t('settings.about.api')}
            </a>
          </dd>
        </dl>
      </Section>
    </div>
  );
}
