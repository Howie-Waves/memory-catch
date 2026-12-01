import { Link, useNavigate, useParams } from 'react-router';
import { Archive, ArrowLeft, Pencil, SquareArrowOutUpRight, Trash2 } from 'lucide-react';
import { sessionDisplayName } from '@memory-catch/client';
import { useRenameSession, useSession, useSessionBulk } from '../model/useSession';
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
  const bulk = useSessionBulk();
  const navigate = useNavigate();
  const openItems = useOpenItems();
  const handlers = useItemRowHandlers();

  if (isLoading) return <div className="mx-auto max-w-4xl p-8"><Skeleton className="h-64" /></div>;
  if (error || !session) return <EmptyState title={t('session.notFound')} action={<Link to="/" className="text-accent-text hover:underline">{t('item.back')}</Link>} />;

  const name = sessionDisplayName(session, locale);
  const onRename = () => {
    const next = window.prompt(t('session.renamePrompt'), session.name ?? '');
    if (next?.trim()) rename.mutate({ id: session.id, name: next.trim() });
  };
  const ids = session.items.map((i) => i.id);
  const activeIds = session.items.filter((i) => i.status === 'active').map((i) => i.id);
  const archiveAll = () =>
    bulk.mutate(
      { ids: activeIds, action: 'archive' },
      { onSuccess: (r) => toast.success(t('session.archived', { n: r.affected })), onError: (e) => toast.error(e.message) },
    );
  const deleteAll = () => {
    if (!window.confirm(t('session.deleteAllConfirm', { n: ids.length }))) return;
    bulk.mutate({ ids, action: 'delete' }, { onSuccess: () => navigate('/'), onError: (e) => toast.error(e.message) });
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
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" icon={<SquareArrowOutUpRight size={15} />} onClick={openAll} title={t('session.openAllHint')}>
            {t('session.openAll')}
          </Button>
          <Button icon={<Archive size={15} />} disabled={!activeIds.length} loading={bulk.isPending && bulk.variables?.action === 'archive'} onClick={archiveAll}>
            {t('session.archiveAll')}
          </Button>
          <Button variant="danger" icon={<Trash2 size={15} />} loading={bulk.isPending && bulk.variables?.action === 'delete'} onClick={deleteAll}>
            {t('session.deleteAll')}
          </Button>
        </div>
      </header>
      <Card className="p-1.5">
        {session.items.map((item) => (
          <ItemRow key={item.id} item={item} {...handlers} />
        ))}
      </Card>
    </div>
  );
}
