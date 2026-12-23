import { useEffect, useId, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Link } from 'react-router';
import { MessageCircle, RefreshCw } from 'lucide-react';
import { ITEM_KINDS } from '@memory-catch/contract/constants';
import type { ItemDetail, ItemKind } from '@memory-catch/contract';
import { kindLabel } from '@memory-catch/client';
import { usePatchItem, useRelated } from '../model/useItem';
import { useItemActions } from '../model/useItemActions';
import { useFacets } from '../../library/model/useLibrary';
import { Badge, Button, buttonClass, Chip, Favicon, Select, Textarea, useToast } from '../../../shared/ui';
import { useI18n, useT, type MessageKey } from '../../../shared/i18n';
import { itemPath } from './ItemRow';

export function SideSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="mb-1.5 text-xs font-semibold text-muted">{title}</h3>
      {children}
    </section>
  );
}

export function TagEditor({ item }: { item: Pick<ItemDetail, 'id' | 'tags'> }) {
  const t = useT();
  const patch = usePatchItem(item.id);
  const { data: facets } = useFacets();
  const listId = useId();
  const [draft, setDraft] = useState('');
  const save = (tags: string[]) => patch.mutate({ tags });
  const add = () => {
    const tag = draft.trim().replace(/^#/, '').slice(0, 40);
    if (tag && !item.tags.includes(tag)) save([...item.tags, tag]);
    setDraft('');
  };
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
    e.preventDefault();
    add();
  };
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {item.tags.map((tag) => (
        <Chip key={tag} onRemove={() => save(item.tags.filter((x) => x !== tag))} removeLabel={t('item.removeTag', { tag })}>
          <Link to={`/library?tag=${encodeURIComponent(tag)}`} className="hover:text-text">
            #{tag}
          </Link>
        </Chip>
      ))}
      <input
        value={draft}
        list={listId}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={onKeyDown}
        onBlur={add}
        placeholder={t('item.addTag')}
        aria-label={t('item.addTag')}
        className="min-w-[110px] flex-1 bg-transparent px-1 py-0.5 text-[13px] text-text placeholder:text-subtle focus:outline-none"
      />
      <datalist id={listId}>
        {facets?.tags.slice(0, 50).map(({ tag }) => (
          <option key={tag} value={tag} />
        ))}
      </datalist>
    </div>
  );
}

/** The user's own words about the page; saved when the field is left. */
export function NoteEditor({ item }: { item: Pick<ItemDetail, 'id' | 'note'> }) {
  const t = useT();
  const toast = useToast();
  const patch = usePatchItem(item.id);
  const [note, setNote] = useState(item.note ?? '');
  useEffect(() => setNote(item.note ?? ''), [item.note]);
  const save = () => {
    if (note.trim() === (item.note ?? '')) return;
    patch.mutate({ note: note.trim() || null }, { onSuccess: () => toast.success(t('item.noteSaved')), onError: (e) => toast.error(e.message) });
  };
  return <Textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} onBlur={save} placeholder={t('item.notePlaceholder')} aria-label={t('item.note')} />;
}

function Related({ item }: { item: ItemDetail }) {
  const t = useT();
  const { data } = useRelated(item.id);
  if (!data?.related.length) return null;
  return (
    <SideSection title={t('item.related')}>
      <ul className="-mx-2">
        {data.related.map(({ item: other }) => (
          <li key={other.id}>
            <Link to={itemPath(other.id)} className="flex items-start gap-2.5 rounded-md px-2 py-1.5 hover:bg-surface-2">
              <Favicon src={other.faviconUrl} domain={other.domain} size={16} className="mt-0.5" />
              <span className="min-w-0">
                <span className="line-clamp-2 text-[13px] leading-snug font-medium">{other.title}</span>
                <span className="text-xs text-subtle">{other.domain}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </SideSection>
  );
}

function Details({ item }: { item: ItemDetail }) {
  const { t, locale } = useI18n();
  const patch = usePatchItem(item.id);
  const toast = useToast();
  const { reprocess } = useItemActions();
  return (
    <details className="group text-[13px]">
      <summary className="cursor-pointer text-xs font-semibold text-muted select-none hover:text-text">{t('item.details')}</summary>
      <div className="mt-3 flex flex-col gap-3">
        <Select value={item.kind ?? ''} onChange={(e) => patch.mutate({ kind: e.target.value as ItemKind })} aria-label={t('item.kind')}>
          {!item.kind && <option value="">{t('item.noKind')}</option>}
          {ITEM_KINDS.map((kind) => (
            <option key={kind} value={kind}>
              {kindLabel(kind, locale)}
            </option>
          ))}
        </Select>
        <ul className="space-y-1">
          {(['extract', 'enrich', 'embed'] as const).map((stage) => (
            <li key={stage} className="flex justify-between gap-2">
              <span className="text-muted">{t(`stage.${stage}` as MessageKey)}</span>
              <Badge tone={item.processing[stage] === 'failed' ? 'warning' : item.processing[stage] === 'done' ? 'success' : 'neutral'}>{t(`stage.${item.processing[stage]}` as MessageKey)}</Badge>
            </li>
          ))}
        </ul>
        {item.processing.error && <p className="text-xs break-words text-warning">{item.processing.error}</p>}
        <Button size="sm" icon={<RefreshCw size={14} />} loading={reprocess.isPending} onClick={() => reprocess.mutate(item.id, { onError: (e) => toast.error(e.message) })}>
          {t('item.reprocess')}
        </Button>
        <div>
          <p className="mb-1 text-xs text-muted">{t('item.captures')}</p>
          <ul className="space-y-1">
            {item.captures.slice(0, 8).map((capture) => (
              <li key={`${capture.sessionId}-${capture.capturedAt}`} className="truncate">
                <Link to={`/sessions/${capture.sessionId}`} className="hover:underline">
                  {capture.sessionName ?? new Date(capture.capturedAt).toLocaleString(locale)}
                </Link>
                {capture.groupTitle && <span className="ml-1 text-subtle">· {capture.groupTitle}</span>}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </details>
  );
}

/** Everything about a page next to its text. */
export function ItemSide({ item }: { item: ItemDetail }) {
  const t = useT();
  return (
    <>
      <Link to={`/chat?item=${item.id}`} className={buttonClass('secondary', 'md', 'w-full')}>
        <MessageCircle size={15} />
        {t('item.askAbout')}
      </Link>
      {item.topic && (
        <SideSection title={t('item.topic')}>
          <Link to={`/topics/${item.topic.id}`} className="mc-link text-[13px] font-medium">
            {item.topic.name}
          </Link>
        </SideSection>
      )}
      <SideSection title={t('item.tags')}>
        <TagEditor item={item} />
      </SideSection>
      <SideSection title={t('item.note')}>
        <NoteEditor item={item} />
      </SideSection>
      <Related item={item} />
      <Details item={item} />
    </>
  );
}
