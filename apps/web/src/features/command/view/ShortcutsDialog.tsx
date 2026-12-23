import { Dialog, Kbd } from '../../../shared/ui';
import { useT, type MessageKey } from '../../../shared/i18n';
import { BROWSER_KEYS, MOD_KEY } from '../../../shared/lib/hotkeys';

const GROUPS: { title: MessageKey; keys: [string[], MessageKey][] }[] = [
  {
    title: 'shortcuts.everywhere',
    keys: [
      [[MOD_KEY, 'K'], 'shortcuts.palette'],
      [['/'], 'shortcuts.search'],
      [['C'], 'nav.newChat'],
      [['['], 'shortcuts.sidebar'],
      [['?'], 'shortcuts.title'],
    ],
  },
  {
    title: 'nav.library',
    keys: [
      [['J', 'K'], 'shortcuts.move'],
      [['↵'], 'shortcuts.read'],
      [['Space'], 'shortcuts.peek'],
      [['X'], 'shortcuts.select'],
      [['O'], 'item.open'],
      [['E'], 'item.archive'],
      [['Esc'], 'shortcuts.back'],
    ],
  },
  {
    title: 'settings.about.shortcuts',
    keys: [
      ...BROWSER_KEYS.map(([key, label]): [string[], MessageKey] => [['Alt', 'Shift', key], label]),
    ],
  },
];

export function ShortcutsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useT();
  return (
    <Dialog open={open} onClose={onClose} title={t('shortcuts.title')} closeLabel={t('common.close')} wide>
      <div className="grid gap-x-10 gap-y-6 pb-2 sm:grid-cols-2">
        {GROUPS.map((group) => (
          <section key={group.title}>
            <h3 className="mb-2 text-xs font-semibold text-muted">{t(group.title)}</h3>
            <dl className="space-y-1.5">
              {group.keys.map(([keys, label]) => (
                <div key={label} className="flex items-center justify-between gap-4">
                  <dt>{t(label)}</dt>
                  <dd className="flex gap-1">
                    {keys.map((key) => (
                      <Kbd key={key}>{key}</Kbd>
                    ))}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </Dialog>
  );
}
