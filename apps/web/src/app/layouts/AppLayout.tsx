import { useState } from 'react';
import { Outlet, ScrollRestoration, useMatch, useNavigate } from 'react-router';
import { CommandPalette } from '../../features/command/view/CommandPalette';
import { ShortcutsDialog } from '../../features/command/view/ShortcutsDialog';
import { ConnectionBanner, ExtensionBanner, PairingBanner } from '../../features/system/view/Banners';
import { cn } from '../../shared/lib/cn';
import { useHotkeys } from '../../shared/lib/hotkeys';
import { useMedia } from '../../shared/lib/useMedia';
import { useStored } from '../../shared/lib/useStored';
import { Sidebar } from './Sidebar';

/** Full app shell for a normal browser tab. */
export function AppLayout() {
  const navigate = useNavigate();
  const small = useMedia('(max-width: 900px)');
  const [folded, setFolded] = useStored('memory-catch.sidebar.folded', false);
  const [open, setOpen] = useState<'palette' | 'shortcuts' | null>(null);
  // a conversation scrolls inside itself: the text field stays at the bottom of the window
  const inChat = useMatch('/chat/*');
  const close = () => setOpen(null);

  useHotkeys({
    'mod+k': () => setOpen((now) => (now === 'palette' ? null : 'palette')),
    '/': () => setOpen('palette'),
    '?': () => setOpen('shortcuts'),
    '[': () => setFolded(!folded),
    c: () => navigate('/chat'),
  });

  return (
    <div className="flex min-h-dvh">
      <Sidebar narrow={small || folded} canFold={!small} onFold={() => setFolded(!folded)} onSearch={() => setOpen('palette')} />
      <main className={cn('flex min-w-0 flex-1 flex-col', inChat && 'h-dvh')}>
        <ConnectionBanner />
        <PairingBanner />
        <ExtensionBanner />
        <div className="min-h-0 flex-1">
          <Outlet />
        </div>
      </main>
      <CommandPalette open={open === 'palette'} onClose={close} onShortcuts={() => setOpen('shortcuts')} />
      <ShortcutsDialog open={open === 'shortcuts'} onClose={close} />
      <ScrollRestoration />
    </div>
  );
}
