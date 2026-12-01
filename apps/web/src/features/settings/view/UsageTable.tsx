import type { UsagePeriod, UsageTotals } from '@memory-catch/contract';
import { useUsage } from '../model/useSettings';
import { useI18n } from '../../../shared/i18n';

/** Calls and tokens for chat and background work: today, last 7 and last 30 days. */
export function UsageTable() {
  const { t, locale } = useI18n();
  const { data } = useUsage();
  if (!data) return null;
  const compact = new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 });
  const periods: [string, UsagePeriod][] = [
    [t('settings.usage.today'), data.today],
    [t('settings.usage.week'), data.last7Days],
    [t('settings.usage.month'), data.last30Days],
  ];
  const cell = (totals: UsageTotals) =>
    totals.calls === 0 ? (
      <span className="text-subtle">—</span>
    ) : (
      <>
        <span className="tabular-nums">{t('settings.usage.tokens', { in: compact.format(totals.inputTokens), out: compact.format(totals.outputTokens) })}</span>
        <span className="block text-[11px] text-subtle tabular-nums">{t('settings.usage.calls', { n: totals.calls })}</span>
      </>
    );
  return (
    <div className="mt-6 border-t border-border pt-6">
      <h3 className="font-medium">{t('settings.usage')}</h3>
      <p className="mb-3 text-[13px] text-muted">{t('settings.usage.desc')}</p>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-[13px]">
          <thead>
            <tr className="text-xs text-muted">
              <th className="py-1.5 pr-3 font-medium" />
              {periods.map(([label]) => (
                <th key={label} className="py-1.5 pr-3 font-medium">
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {(['chat', 'background'] as const).map((slot) => (
              <tr key={slot} className="border-t border-border align-top">
                <th className="py-2 pr-3 font-normal text-muted">{t(`settings.usage.${slot}`)}</th>
                {periods.map(([label, period]) => (
                  <td key={label} className="py-2 pr-3">
                    {cell(period[slot])}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {data.byModel.length > 1 && (
        <p className="mt-2 text-xs text-subtle">
          {data.byModel.map((m) => `${m.model} ${t('settings.usage.calls', { n: m.calls })}`).join(' · ')}
        </p>
      )}
    </div>
  );
}
