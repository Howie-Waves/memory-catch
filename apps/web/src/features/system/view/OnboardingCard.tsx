import { Link } from 'react-router';
import { Check } from 'lucide-react';
import { useOnboarding, type OnboardingStepKey } from '../model/useSystem';
import { Button, Card } from '../../../shared/ui';
import { useT, type MessageKey } from '../../../shared/i18n';
import { cn } from '../../../shared/lib/cn';

const HINTS: Partial<Record<OnboardingStepKey, MessageKey>> = {
  extension: 'onboarding.extension.hint',
  model: 'onboarding.model.hint',
  firstCatch: 'onboarding.firstCatch.hint',
};

export function OnboardingCard() {
  const t = useT();
  const { steps, visible, dismiss } = useOnboarding();
  if (!visible) return null;
  return (
    <Card className="p-5">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-base font-semibold">{t('onboarding.title')}</h2>
        <Button variant="ghost" size="sm" onClick={dismiss}>
          {t('onboarding.dismiss')}
        </Button>
      </div>
      <ol className="grid gap-3 sm:grid-cols-2">
        {steps.map((step, index) => {
          const hint = HINTS[step.key];
          return (
            <li key={step.key} className="flex gap-3">
              <span
                className={cn(
                  'mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold',
                  step.done ? 'bg-success text-white' : 'border border-border-strong text-muted',
                )}
              >
                {step.done ? <Check size={12} strokeWidth={3} /> : index + 1}
              </span>
              <div>
                <p className={cn('text-sm font-medium', step.done && 'text-muted line-through')}>{t(`onboarding.${step.key}` as MessageKey)}</p>
                {!step.done && hint && <p className="mt-0.5 text-xs text-muted">{t(hint)}</p>}
                {!step.done && step.key === 'model' && (
                  <Link to="/settings" className="mt-1 inline-block text-xs font-medium text-accent-text hover:underline">
                    {t('onboarding.goSettings')} →
                  </Link>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </Card>
  );
}
