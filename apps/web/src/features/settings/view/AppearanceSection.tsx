import type { Locale } from '@memory-catch/client';
import { Tabs } from '../../../shared/ui';
import { useI18n } from '../../../shared/i18n';
import { useTheme, type ThemePreference } from '../../../shared/lib/theme';
import { Group, Row } from './parts';

export function AppearanceSection() {
  const { t, locale, setLocale } = useI18n();
  const { theme, setTheme } = useTheme();
  return (
    <Group title={t('settings.section.appearance')}>
      <Row label={t('settings.theme')}>
        <Tabs<ThemePreference>
          label={t('settings.theme')}
          value={theme}
          onChange={setTheme}
          options={(['system', 'light', 'dark'] as const).map((value) => ({ value, label: t(`settings.theme.${value}`) }))}
        />
      </Row>
      <Row label={t('settings.language')} hint={t('settings.language.hint')}>
        <Tabs<Locale>
          label={t('settings.language')}
          value={locale}
          onChange={setLocale}
          options={[
            { value: 'zh-CN', label: '简体中文' },
            { value: 'en', label: 'English' },
          ]}
        />
      </Row>
    </Group>
  );
}
