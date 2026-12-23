import { ALargeSmall } from 'lucide-react';
import { Menu, Tabs } from '../../../shared/ui';
import { useStored } from '../../../shared/lib/useStored';
import { useT, type MessageKey } from '../../../shared/i18n';

export interface ReaderPrefs {
  size: 's' | 'm' | 'l' | 'xl';
  font: 'sans' | 'serif';
  width: 'narrow' | 'wide';
}

const SIZES: Record<ReaderPrefs['size'], string> = { s: 'text-[15px]', m: 'text-[17px]', l: 'text-[19px]', xl: 'text-[21px]' };

export function useReaderPrefs() {
  const [prefs, setPrefs] = useStored<ReaderPrefs>('memory-catch.reader', { size: 'm', font: 'sans', width: 'narrow' });
  return {
    prefs,
    setPrefs,
    textClass: `${SIZES[prefs.size] ?? SIZES.m} leading-[1.8] ${prefs.font === 'serif' ? 'font-serif' : ''}`,
    widthClass: prefs.width === 'wide' ? 'max-w-[860px]' : 'max-w-[680px]',
  };
}

/** Letter size, typeface and line length of the reading page. */
export function ReaderSettings({ prefs, onChange }: { prefs: ReaderPrefs; onChange: (prefs: ReaderPrefs) => void }) {
  const t = useT();
  const choice = <K extends keyof ReaderPrefs>(key: K, values: ReaderPrefs[K][]) => (
    <div className="flex items-center justify-between gap-6">
      <span className="text-[13px] text-muted">{t(`reader.${key}` as MessageKey)}</span>
      <Tabs
        label={t(`reader.${key}` as MessageKey)}
        value={prefs[key] as string}
        onChange={(value) => onChange({ ...prefs, [key]: value })}
        options={values.map((value) => ({ value: value as string, label: t(`reader.${key}.${value}` as MessageKey) }))}
      />
    </div>
  );
  return (
    <Menu label={t('reader.settings')} trigger={<ALargeSmall size={18} />} panel className="w-max">
      <div className="flex flex-col gap-3">
        {choice('size', ['s', 'm', 'l', 'xl'])}
        {choice('font', ['sans', 'serif'])}
        {choice('width', ['narrow', 'wide'])}
      </div>
    </Menu>
  );
}
