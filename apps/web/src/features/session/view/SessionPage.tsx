import { Link, useParams } from 'react-router';
import { ArrowLeft, Pencil, SquareArrowOutUpRight } from 'lucide-react';
import { sessionDisplayName } from '@memory-catch/client';
import { useRenameSession, useSession } from '../model/useSession';
import { useOpenItems } from '../../open/model/useOpenItems';
import { ItemRow } from '../../item/view/ItemRow';
import { useItemRowHandlers } from '../../item/view/useItemRowHandlers';
import { Button, Card, EmptyState, IconButton, Skeleton, useToast } from '../../../shared/ui';
import { useI18n, type MessageKey } from '../../../shared/i18n';

export function SessionPage() {
  const { t, locale } = useI18n();
  const toast = useToast();
  const id = Number(useParams().id);
  const { data: session, isLoading, error } = useSession(id);
  const rename = useRenameSession();
  const openItems = useOpenItems();
  const handlers = useItemRowHandlers();

  if (isLoading) return <div className="mx-auto max-w-4xl p-8"><Skeleton className="h-64" /></div>;
  if (error || !session) return <EmptyState title={t('session.notFound')} action={<Link to="/" className="text-accent-text hover:underline">{t('item.back')}</Link>} />;

  const name = sessionDisplayName(session, locale);
  const onRename = () => {
    const next = window.prompt(t('session.renamePrompt'), session.name ?? '');
    if (next?.trim()) rename.mutate({ id: session.id, name: next.trim() });
  };
  const openAll = async () => {
    try {
      const opened = await openItems(session.items.map((i) => ({ id: i.id, url: i.url })), { groupTitle: session.name ?? undefined, newWindow: session.items.length > 1 });
      toast.success(t('chat.opened', { n: opened }));
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-5 px-6 py-6">
      <Link to="/" className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-text">
        <ArrowLeft size={14} />
        {t('nav.library')}
      </Link>
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-1">
            <h1 className="text-xl font-semibold">{name}</h1>
            <IconButton size="sm" label={t('library.rename')} onClick={onRename}>
              <Pencil size={14} />
            </IconButton>
          </div>
          <p className="text-sm text-muted">
            {new Date(session.createdAt).toLocaleString(locale)} · {t('library.items', { n: session.itemCount })} · {t(`session.source.${session.source}` as MessageKey)}
          </p>
        </div>
        <Button variant="primary" icon={<SquareArrowOutUpRight size={15} />} onClick={openAll} title={t('session.openAllHint')}>
          {t('session.openAll')}
        </Button>
      </header>
      <Card className="p-1.5">
        {session.items.map((item) => (
          <ItemRow key={item.id} item={item} {...handlers} />
        ))}
      </Card>
    </div>
  );
}
