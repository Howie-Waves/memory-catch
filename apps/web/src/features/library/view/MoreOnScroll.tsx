import { useEffect, useRef } from 'react';
import { Button } from '../../../shared/ui';
import { useT } from '../../../shared/i18n';

/** Loads the next part of a long list when its end comes near; the button is there for everyone else. */
export function MoreOnScroll({ feed }: { feed: { hasNextPage: boolean; isFetchingNextPage: boolean; fetchNextPage: () => unknown } }) {
  const t = useT();
  const ref = useRef<HTMLDivElement>(null);
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = feed;
  useEffect(() => {
    if (!hasNextPage || isFetchingNextPage || !ref.current || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver((entries) => entries.some((entry) => entry.isIntersecting) && void fetchNextPage(), { rootMargin: '600px' });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage]);
  if (!hasNextPage) return null;
  return (
    <div ref={ref} className="flex justify-center py-3">
      <Button variant="ghost" loading={isFetchingNextPage} onClick={() => void fetchNextPage()}>
        {t('library.loadMore')}
      </Button>
    </div>
  );
}
