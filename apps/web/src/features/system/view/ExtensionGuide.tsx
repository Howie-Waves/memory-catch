import { Fragment } from 'react';
import { useSettings } from '../../settings/model/useSettings';
import { CopyButton } from '../../../shared/ui';
import { useT } from '../../../shared/i18n';

function Copyable({ text }: { text: string }) {
  const t = useT();
  return (
    <span className="inline-flex max-w-full items-center rounded-sm bg-surface-3/70 pl-2">
      <code className="font-mono text-xs wrap-anywhere text-text">
        {text.split(/(?<=\/)/).map((part, i) => (
          <Fragment key={i}>
            {part}
            <wbr />
          </Fragment>
        ))}
      </code>
      <CopyButton text={text} label={t('common.copy')} />
    </span>
  );
}

/** How to install the browser extension, with the folder to choose. */
export function ExtensionGuide() {
  const t = useT();
  const folder = useSettings().data?.runtime.extensionDir;
  return (
    <ol className="list-decimal space-y-2 pl-5 text-[13px] text-muted marker:text-subtle">
      <li>
        {t('extension.step1')} <Copyable text="chrome://extensions" />
      </li>
      <li>{t('extension.step2')}</li>
      <li>
        {t('extension.step3')} <Copyable text={folder ?? 'apps/extension/dist'} />
        <span className="mt-0.5 block text-xs text-subtle">{t('extension.step3Hint')}</span>
      </li>
      <li>{t('extension.step4')}</li>
    </ol>
  );
}
