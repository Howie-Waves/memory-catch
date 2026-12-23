import type { ComponentType } from 'react';
import { NavLink, useParams } from 'react-router';
import { Database, Info, Palette, Plug, Search, Shield, Sparkles } from 'lucide-react';
import type { Settings } from '@memory-catch/contract';
import { useSettings } from '../model/useSettings';
import { EmptyState, Skeleton } from '../../../shared/ui';
import { useT } from '../../../shared/i18n';
import { cn } from '../../../shared/lib/cn';
import { AboutSection } from './AboutSection';
import { AppearanceSection } from './AppearanceSection';
import { ConnectionsSection } from './ConnectionsSection';
import { DataSection } from './DataSection';
import { ModelsSection } from './ModelsSection';
import { PrivacySection } from './PrivacySection';
import { SearchSection } from './SearchSection';

const SECTIONS = {
  models: { icon: Sparkles, Section: ModelsSection },
  privacy: { icon: Shield, Section: PrivacySection },
  connections: { icon: Plug, Section: ConnectionsSection },
  search: { icon: Search, Section: SearchSection },
  appearance: { icon: Palette, Section: AppearanceSection },
  data: { icon: Database, Section: DataSection },
  about: { icon: Info, Section: AboutSection },
} satisfies Record<string, { icon: typeof Info; Section: ComponentType<{ settings: Settings }> }>;
type SectionKey = keyof typeof SECTIONS;

export function SettingsPage() {
  const t = useT();
  const { section } = useParams();
  const key: SectionKey = section && section in SECTIONS ? (section as SectionKey) : 'models';
  const { data: settings, isLoading, error } = useSettings();
  const { Section } = SECTIONS[key];
  return (
    <div className="mx-auto flex w-full max-w-[960px] flex-col gap-6 px-6 py-8 md:flex-row md:gap-10">
      <nav aria-label={t('nav.settings')} className="mc-scroll flex shrink-0 gap-0.5 overflow-x-auto md:sticky md:top-8 md:w-44 md:flex-col md:self-start">
        <h1 className="mb-3 hidden px-2.5 text-2xl font-semibold tracking-tight md:block">{t('nav.settings')}</h1>
        {(Object.keys(SECTIONS) as SectionKey[]).map((name) => {
          const { icon: Icon } = SECTIONS[name];
          return (
            <NavLink
              key={name}
              to={`/settings/${name}`}
              className={cn(
                'flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm whitespace-nowrap transition-colors',
                name === key ? 'bg-surface-3/80 font-medium text-text' : 'text-muted hover:bg-surface-3/50 hover:text-text',
              )}
              aria-current={name === key ? 'page' : undefined}
            >
              <Icon size={15} className="shrink-0" />
              {t(`settings.section.${name}`)}
            </NavLink>
          );
        })}
      </nav>
      <div className="flex min-w-0 flex-1 flex-col gap-9">
        {isLoading && <Skeleton className="h-96" />}
        {error && <EmptyState title={t('chat.error')} body={error.message} />}
        {settings && <Section settings={settings} />}
      </div>
    </div>
  );
}
