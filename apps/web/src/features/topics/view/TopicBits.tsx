import { Bars, type Bar } from '../../../shared/ui';
import { useI18n } from '../../../shared/i18n';

const WEEK = 7 * 86_400_000;

/** Pages per week over the last twelve weeks. */
export function TopicTrend({ weekly, height = 28, className }: { weekly: number[]; height?: number; className?: string }) {
  const { t, locale } = useI18n();
  const now = Date.now();
  const bars = weekly.map((value, i): Bar => {
    const back = weekly.length - 1 - i;
    const start = new Date(now - back * WEEK).toLocaleDateString(locale, { month: 'short', day: 'numeric' });
    return { value, text: t('library.pages', { n: value }), label: back === 0 ? t('topics.thisWeek') : t('topics.weekUntil', { date: start }) };
  });
  return <Bars bars={bars} height={height} label={t('topics.trend')} className={className} />;
}
