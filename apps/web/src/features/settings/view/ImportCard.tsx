import { useState, type DragEvent } from 'react';
import { FileUp } from 'lucide-react';
import { readImport, useImport, type ImportSource } from '../model/useSettings';
import { Button, buttonClass, Switch, Textarea, useToast } from '../../../shared/ui';
import { useT } from '../../../shared/i18n';
import { cn } from '../../../shared/lib/cn';

/** Brings pages in from bookmarks, a list of links or an export file. */
export function ImportCard() {
  const t = useT();
  const toast = useToast();
  const load = useImport();
  const [source, setSource] = useState<{ from: ImportSource; name: string } | null>(null);
  const [text, setText] = useState('');
  const [fetchContent, setFetchContent] = useState(true);
  const [over, setOver] = useState(false);

  const read = (content: string, name: string) => {
    const from = readImport(content);
    if (from) setSource({ from, name });
    else toast.error(t('import.nothing'));
  };
  const readFile = async (file: File | undefined) => file && read(await file.text(), file.name.replace(/\.[a-z]+$/i, ''));
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    void readFile(e.dataTransfer.files[0]);
  };
  const start = () => {
    if (!source) return;
    load.mutate(
      { source: source.from, name: source.name || undefined, fetchContent },
      {
        onSuccess: (result) => {
          toast.success(t('import.done', { ...result }));
          setSource(null);
          setText('');
        },
        onError: (e) => toast.error(e.message),
      },
    );
  };

  if (source) {
    const { from } = source;
    return (
      <div className="flex flex-col gap-3">
        <p className="text-sm">{from.type === 'export' ? t('import.foundExport', { n: from.pages }) : t('import.foundLinks', { n: from.links.length })}</p>
        {from.type === 'links' && (
          <>
            <ul className="mc-scroll max-h-40 space-y-0.5 overflow-y-auto rounded-md border border-border bg-surface-2 px-3 py-2 text-[13px]">
              {from.links.slice(0, 50).map((link) => (
                <li key={link.url} className="truncate" title={link.url}>
                  {link.title || link.url}
                </li>
              ))}
              {from.links.length > 50 && <li className="text-subtle">{t('import.more', { n: from.links.length - 50 })}</li>}
            </ul>
            <Switch checked={fetchContent} onChange={setFetchContent} label={t('import.fetch')} />
          </>
        )}
        <div className="flex gap-2">
          <Button variant="primary" loading={load.isPending} onClick={start}>
            {t('import.start')}
          </Button>
          <Button disabled={load.isPending} onClick={() => setSource(null)}>
            {t('common.cancel')}
          </Button>
        </div>
      </div>
    );
  }
  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={onDrop}
      className={cn('flex flex-col gap-3 rounded-md border border-dashed p-4 transition-colors', over ? 'border-mark-line bg-mark-soft' : 'border-border-strong')}
    >
      <div className="flex flex-wrap items-center gap-3 text-[13px] text-muted">
        <label className={buttonClass('secondary', 'md', 'cursor-pointer focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ink')}>
          <FileUp size={15} />
          {t('import.choose')}
          <input
            type="file"
            accept=".html,.htm,.json,.txt,.md,.csv,text/html,application/json,text/plain"
            className="sr-only"
            onChange={(e) => {
              void readFile(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
        </label>
        {t('import.drop')}
      </div>
      <Textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} placeholder={t('import.paste')} aria-label={t('import.paste')} />
      {text.trim() && (
        <Button className="self-start" onClick={() => read(text, '')}>
          {t('import.read')}
        </Button>
      )}
    </div>
  );
}
