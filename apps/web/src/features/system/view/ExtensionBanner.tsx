import { useState } from 'react';
import { ChevronDown, ChevronUp, Copy, PlugZap } from 'lucide-react';
import { useSettings } from '../../settings/model/useSettings';
import { useBridge } from '../../../shared/bridge/BridgeProvider';
import { Button, useToast } from '../../../shared/ui';
import { useT } from '../../../shared/i18n';

const COLLAPSE_KEY = 'mc.extensionBanner.collapsed';

function CopyButton({ text }: { text: string }) {
  const t = useT();
  const toast = useToast();
  return (
    <Button
      size="sm"
      variant="ghost"
      icon={<Copy size={13} />}
      onClick={() => void navigator.clipboard.writeText(text).then(() => toast.success(t('common.copied')))}
    >
      {t('common.copy')}
    </Button>
  );
}

/**
 * Without the browser extension Memory-Catch can neither remember pages nor see tabs: say so plainly,
 * with the exact steps (and folder) to install it. Collapsible, but never gone while it is missing.
 */
export function ExtensionBanner() {
  const t = useT();
  const { available, checked } = useBridge();
  const { data: settings } = useSettings();
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(COLLAPSE_KEY) === '1');
  if (!checked || available) return null;
  const folder = settings?.runtime.extensionDir ?? 'apps/extension/dist';
  const toggle = () => {
    localStorage.setItem(COLLAPSE_KEY, collapsed ? '0' : '1');
    setCollapsed(!collapsed);
  };
  return (
    <section role="alert" className="border-b border-warning/30 bg-warning-soft px-5 py-3 text-[13px] text-text">
      <div className="flex items-center gap-2">
        <PlugZap size={16} className="shrink-0 text-warning" />
        <p className="flex-1 font-medium">{t('extensionBanner.title')}</p>
        <Button size="sm" variant="ghost" icon={collapsed ? <ChevronDown size={14} /> : <ChevronUp size={14} />} onClick={toggle}>
          {collapsed ? t('extensionBanner.show') : t('extensionBanner.hide')}
        </Button>
      </div>
      {!collapsed && (
        <ol className="mt-2 ml-6 list-decimal space-y-1.5 text-muted">
          <li>
            {t('extensionBanner.step1')} <code className="rounded bg-surface px-1.5 py-0.5 font-mono text-xs text-text">chrome://extensions</code>{' '}
            <CopyButton text="chrome://extensions" />
          </li>
          <li>{t('extensionBanner.step2')}</li>
          <li>
            {t('extensionBanner.step3')} <code className="rounded bg-surface px-1.5 py-0.5 font-mono text-xs break-all text-text">{folder}</code>{' '}
            <CopyButton text={folder} />
            <span className="block text-xs text-subtle">{t('extensionBanner.step3Hint')}</span>
          </li>
          <li>{t('extensionBanner.step4')}</li>
        </ol>
      )}
    </section>
  );
}
