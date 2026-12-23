import { Link } from 'react-router';
import { ArrowRight, Check } from 'lucide-react';
import { useOnboarding } from '../model/useSystem';
import { Button, Card } from '../../../shared/ui';
import { useT } from '../../../shared/i18n';
import { cn } from '../../../shared/lib/cn';
import { ExtensionGuide } from './ExtensionGuide';

/** The way to a working setup; gone once everything is done, or when the user has seen enough of it. */
export function OnboardingCard() {
  const t = useT();
  const { steps, visible, dismiss } = useOnboarding();
  if (!visible) return null;
  return (
    <Card className="p-5">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="text-[15px] font-semibold">{t('onboarding.title')}</h2>
        <Button variant="ghost" size="sm" onClick={dismiss}>
          {t('onboarding.dismiss')}
        </Button>
      </div>
      <ol className="space-y-3.5">
        {steps.map(({ key, done }, index) => (
          <li key={key} className="flex gap-3">
            <span
              className={cn(
                'mt-px flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold',
                done ? 'bg-success-soft text-success' : 'border border-border-strong text-muted',
              )}
            >
              {done ? <Check size={12} strokeWidth={3} /> : index + 1}
            </span>
            <div className="min-w-0 flex-1">
              <p className={done ? 'text-muted' : 'font-medium'}>{t(`onboarding.${key}`)}</p>
              {!done && key !== 'service' && <p className="text-[13px] text-muted">{t(`onboarding.${key}.hint`)}</p>}
              {!done && key === 'extension' && (
                <div className="mt-3">
                  <ExtensionGuide />
                </div>
              )}
              {!done && key === 'model' && (
                <Link to="/settings/models" className="mc-link mt-1 inline-flex items-center gap-1 text-[13px]">
                  {t('onboarding.model.go')}
                  <ArrowRight size={13} />
                </Link>
              )}
            </div>
          </li>
        ))}
      </ol>
    </Card>
  );
}
