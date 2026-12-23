import { Link, useNavigate, useParams } from 'react-router';
import { Archive, ArrowLeft, Pencil, SquareArrowOutUpRight, Trash2 } from 'lucide-react';
import { sessionDisplayName } from '@memory-catch/client';
import { useRenameSession, useSession } from '../model/useSession';
import { ItemRow } from '../../item/view/ItemRow';
import { useItemHandlers } from '../../item/view/useItemHandlers';
import { Button, EmptyState, IconButton, PageHeader, Skeleton, useAsk, useToast } from '../../../shared/ui';
import { useI18n, type MessageKey } from '../../../shared/i18n';

/** One batch of pages that were saved together. */
export function SessionPage() {
  const { t, locale } = useI18n();
  const toast = useToast();
  const { ask } = useAsk();
  const id = Number(useParams().id);
  const { data: session, isLoading, error } = useSession(id);
  const rename = useRenameSession();
  const navigate = useNavigate();
  const handlers = useItemHandlers();

  if (isLoading) return <Skeleton className="mx-auto mt-10 h-64 max-w-4xl" />;
  if (error || !session) {
    return (
      <EmptyState
        title={t('session.notFound')}
        action={
          <Link to="/library" className="mc-link">
            {t('nav.library')}
          </Link>
        }
      />
    );
  }

  const active = session.items.filter((item) => item.status === 'active').map((item) => item.id);
  const onRename = async () => {
    const name = await ask({ title: t('session.renameTitle'), initial: session.name ?? '', placeholder: t('session.renamePlaceholder'), action: t('common.save'), maxLength: 200 });
    if (name) rename.mutate({ id: session.id, name }, { onError: (e) => toast.error(e.message) });
  };

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-5 px-6 py-8">
      <Link to="/library?view=sessions" className="inline-flex items-center gap-1.5 self-start text-[13px] text-muted hover:text-text">
        <ArrowLeft size={14} />
        {t('library.view.sessions')}
      </Link>
      <PageHeader
        title={
          <span className="inline-flex items-center gap-1">
            {sessionDisplayName(session, locale)}
            <IconButton size="sm" label={t('common.rename')} onClick={() => void onRename()}>
              <Pencil size={14} />
            </IconButton>
          </span>
        }
        note={`${new Date(session.createdAt).toLocaleString(locale)} · ${t('library.pages', { n: session.itemCount })} · ${t(`session.source.${session.source}` as MessageKey)}`}
        action={
          <>
            <Button
              variant="primary"
              icon={<SquareArrowOutUpRight size={15} />}
              disabled={!session.items.length}
              title={t('session.openAllHint')}
              onClick={() => handlers.open(session.items, { groupTitle: session.name ?? undefined })}
            >
              {t('session.openAll')}
            </Button>
            <Button icon={<Archive size={15} />} disabled={!active.length} onClick={() => handlers.archive(active, true)}>
              {t('session.archiveAll')}
            </Button>
            <Button variant="danger" icon={<Trash2 size={15} />} disabled={!session.items.length} onClick={() => void handlers.remove(session.items.map((item) => item.id)).then((gone) => gone && navigate('/library'))}>
              {t('session.deleteAll')}
            </Button>
          </>
        }
      />
      <div className="-mx-3">
        {session.items.map((item) => (
          <ItemRow key={item.id} item={item} handlers={handlers} />
        ))}
      </div>
    </div>
  );
}
