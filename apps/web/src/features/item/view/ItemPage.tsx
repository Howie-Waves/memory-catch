import { useEffect, useState, type KeyboardEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { ArrowLeft, Archive, ArchiveRestore, ExternalLink, RefreshCw, Trash2 } from 'lucide-react';
import { ITEM_KINDS, type ItemDetail, type ItemKind } from '@memory-catch/contract';
import { kindLabel, relativeTime } from '@memory-catch/client';
import { useItem, usePatchItem } from '../model/useItem';
import { useItemActions } from '../../library/model/useLibrary';
import { useOpenItems } from '../../open/model/useOpenItems';
import { Badge, Button, Card, EmptyState, Favicon, Select, Skeleton, Tag, Textarea, useToast } from '../../../shared/ui';
import { useI18n, type MessageKey } from '../../../shared/i18n';
import { ProcessingBadge } from './ItemBits';

function TagEditor({ item }: { item: ItemDetail }) {
  const { t } = useI18n();
  const patch = usePatchItem(item.id);
  const [draft, setDraft] = useState('');
  const save = (tags: string[]) => patch.mutate({ tags });
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
    e.preventDefault();
    const tag = draft.trim().replace(/^#/, '');
    if (tag && !item.tags.includes(tag)) save([...item.tags, tag]);
    setDraft('');
  };
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {item.tags.map((tag) => (
        <Tag key={tag} onRemove={() => save(item.tags.filter((x) => x !== tag))} removeLabel={`remove ${tag}`}>
          #{tag}
        </Tag>
      ))}
      <input
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={onKeyDown}
        placeholder={t('item.addTag')}
        aria-label={t('item.addTag')}
        className="min-w-[140px] flex-1 bg-transparent px-1 py-0.5 text-[13px] text-text placeholder:text-subtle focus:outline-none"
      />
    </div>
  );
}

function NoteEditor({ item }: { item: ItemDetail }) {
  const { t } = useI18n();
  const toast = useToast();
  const patch = usePatchItem(item.id);
  const [note, setNote] = useState(item.note ?? '');
  useEffect(() => setNote(item.note ?? ''), [item.note]);
  const dirty = note !== (item.note ?? '');
  return (
    <div className="flex flex-col gap-2">
      <Textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder={t('item.notePlaceholder')} aria-label={t('item.note')} />
      {dirty && (
        <Button size="sm" variant="primary" className="self-end" loading={patch.isPending} onClick={() => patch.mutate({ note: note.trim() || null }, { onSuccess: () => toast.success(t('item.saved')) })}>
          {t('settings.save')}
        </Button>
      )}
    </div>
  );
}

function ReaderText({ item }: { item: ItemDetail }) {
  const { t } = useI18n();
  const [expanded, setExpanded] = useState(false);
  if (!item.text) return <p className="text-sm text-muted">{t('item.noText')}</p>;
  const long = item.text.length > 1800;
  return (
    <div>
      <div className={`text-[14px] leading-7 whitespace-pre-wrap text-text ${!expanded && long ? 'max-h-[28rem] overflow-hidden [mask-image:linear-gradient(to_bottom,black_75%,transparent)]' : ''}`}>
        {item.text}
      </div>
      {long && (
        <Button variant="ghost" size="sm" className="mt-2" onClick={() => setExpanded((v) => !v)}>
          {expanded ? t('item.showLess') : t('item.showMore')}
        </Button>
      )}
      {item.textTruncated && <p className="mt-2 text-xs text-muted">{t('item.textTruncated')}</p>}
    </div>
  );
}

export function ItemPage() {
  const { t, locale } = useI18n();
  const toast = useToast();
  const navigate = useNavigate();
  const id = Number(useParams().id);
  const { data: item, isLoading, error } = useItem(id);
  const patch = usePatchItem(id);
  const actions = useItemActions();
  const openItems = useOpenItems();

  if (isLoading) return <div className="mx-auto max-w-5xl p-8"><Skeleton className="h-96" /></div>;
  if (error || !item) return <EmptyState title={t('item.notFound')} action={<Link to="/" className="text-accent-text hover:underline">{t('item.back')}</Link>} />;

  const meta = item.meta;
  const open = () => void openItems([{ id: item.id, url: item.url }]).catch((e: Error) => toast.error(e.message));

  return (
    <div className="mx-auto w-full max-w-5xl px-6 py-6">
      <Button variant="ghost" size="sm" icon={<ArrowLeft size={14} />} onClick={() => navigate(-1)} className="mb-4">
        {t('item.back')}
      </Button>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
        <article className="flex min-w-0 flex-col gap-5">
          <header className="flex flex-col gap-3">
            <div className="flex items-center gap-2 text-sm text-muted">
              <Favicon src={item.faviconUrl} domain={item.domain} size={18} />
              <span>{meta.siteName ?? item.domain}</span>
              <ProcessingBadge processing={item.processing} origin={item.origin} />
            </div>
            <h1 className="text-2xl leading-snug font-semibold">{item.title}</h1>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-muted">
              {meta.authors?.length ? <span>{t('item.authors')}：{meta.authors.slice(0, 6).join(', ')}{meta.authors.length > 6 ? ' …' : ''}</span> : meta.byline && <span>{meta.byline}</span>}
              {meta.publishedAt && <span>{t('item.published')} {meta.publishedAt.slice(0, 10)}</span>}
              <span>{relativeTime(item.lastCapturedAt, Date.now(), locale)}</span>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="primary" icon={<ExternalLink size={15} />} onClick={open}>
                {t('item.open')}
              </Button>
              <a href={item.url} target="_blank" rel="noreferrer" className="self-center truncate text-xs text-subtle hover:text-muted">
                {item.url}
              </a>
            </div>
          </header>

          {item.summary && (
            <Card className="bg-accent-soft/40 p-4">
              <h2 className="mb-1.5 text-xs font-semibold tracking-wide text-accent-text uppercase">{t('item.summary')}</h2>
              <p className="leading-relaxed">{item.summary}</p>
              {item.keyPoints.length > 0 && (
                <ul className="mt-3 list-disc space-y-1 pl-5 text-[13px] text-muted">
                  {item.keyPoints.map((point) => (
                    <li key={point}>{point}</li>
                  ))}
                </ul>
              )}
            </Card>
          )}

          <section>
            <h2 className="mb-2 text-xs font-semibold tracking-wide text-muted uppercase">{t('item.text')}</h2>
            <ReaderText item={item} />
          </section>
        </article>

        <aside className="flex flex-col gap-5">
          <Card className="flex flex-col gap-4 p-4">
            <div>
              <h3 className="mb-1.5 text-xs font-semibold text-muted">{t('item.tags')}</h3>
              <TagEditor item={item} />
            </div>
            <div>
              <h3 className="mb-1.5 text-xs font-semibold text-muted">{t('item.note')}</h3>
              <NoteEditor item={item} />
            </div>
            <div>
              <h3 className="mb-1.5 text-xs font-semibold text-muted">{t('item.kind')}</h3>
              <Select value={item.kind ?? ''} onChange={(e) => patch.mutate({ kind: e.target.value as ItemKind })} aria-label={t('item.kind')}>
                {!item.kind && <option value="">—</option>}
                {ITEM_KINDS.map((kind) => (
                  <option key={kind} value={kind}>
                    {kindLabel(kind, locale)}
                  </option>
                ))}
              </Select>
            </div>
          </Card>

          <Card className="p-4">
            <h3 className="mb-2 text-xs font-semibold text-muted">{t('item.processing')}</h3>
            <ul className="space-y-1 text-[13px]">
              {(['extract', 'enrich', 'embed'] as const).map((stage) => (
                <li key={stage} className="flex justify-between gap-2">
                  <span className="text-muted">{t(`stage.${stage}` as MessageKey)}</span>
                  <Badge tone={item.processing[stage] === 'failed' ? 'warning' : item.processing[stage] === 'done' ? 'success' : 'neutral'}>
                    {t(`stage.${item.processing[stage]}` as MessageKey)}
                  </Badge>
                </li>
              ))}
            </ul>
            {item.processing.error && <p className="mt-2 text-xs break-words text-warning">{item.processing.error}</p>}
            <Button size="sm" className="mt-3 w-full" icon={<RefreshCw size={14} />} loading={actions.reprocess.isPending} onClick={() => actions.reprocess.mutate(item)}>
              {t('item.reprocess')}
            </Button>
          </Card>

          <Card className="p-4">
            <h3 className="mb-2 text-xs font-semibold text-muted">{t('item.captures')}</h3>
            <ul className="space-y-1.5 text-[13px]">
              {item.captures.map((capture) => (
                <li key={`${capture.sessionId}-${capture.capturedAt}`}>
                  <Link to={`/sessions/${capture.sessionId}`} className="hover:underline">
                    {capture.sessionName ?? new Date(capture.capturedAt).toLocaleString(locale)}
                  </Link>
                  {capture.groupTitle && <span className="ml-1 text-subtle">· {capture.groupTitle}</span>}
                </li>
              ))}
            </ul>
          </Card>

          <div className="flex gap-2">
            <Button
              className="flex-1"
              icon={item.status === 'archived' ? <ArchiveRestore size={15} /> : <Archive size={15} />}
              onClick={() => actions.setArchived.mutate({ item, archived: item.status !== 'archived' })}
            >
              {item.status === 'archived' ? t('item.unarchive') : t('item.archive')}
            </Button>
            <Button
              variant="danger"
              icon={<Trash2 size={15} />}
              onClick={() => {
                if (window.confirm(t('item.deleteConfirm'))) actions.remove.mutate(item, { onSuccess: () => navigate('/') });
              }}
            >
              {t('item.delete')}
            </Button>
          </div>
        </aside>
      </div>
    </div>
  );
}
