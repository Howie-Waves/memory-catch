import { useEffect, useRef } from 'react';
import type { MessageKey } from '../i18n';

/** Shortcuts of the browser extension (all with Alt + Shift), as in its manifest. */
export const BROWSER_KEYS: [string, MessageKey][] = [
  ['F', 'settings.about.shortcutFind'],
  ['S', 'settings.about.shortcutTab'],
  ['W', 'settings.about.shortcutWindow'],
  ['M', 'settings.about.shortcutPanel'],
];

const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) && (target as HTMLInputElement).type !== 'checkbox';

/** "mod+k", "?", "j", "escape", "space": the name of the key that was pressed. */
function nameOf(event: KeyboardEvent): string {
  const key = event.key === ' ' ? 'space' : event.key.toLowerCase();
  return event.metaKey || event.ctrlKey ? `mod+${key}` : key;
}

/**
 * Keyboard shortcuts for the whole window. Plain letters are ignored while the user types, picks from a menu or
 * has a dialog open; combinations with ⌘/Ctrl always work.
 */
export function useHotkeys(keys: Record<string, (event: KeyboardEvent) => void>, enabled = true): void {
  const current = useRef(keys);
  current.current = keys;
  useEffect(() => {
    if (!enabled) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.altKey) return;
      const name = nameOf(event);
      const handler = current.current[name];
      if (!handler) return;
      if (!name.startsWith('mod+') && (isTyping(event.target) || document.querySelector('dialog[open], [role="menu"]'))) return;
      // the space bar and Enter belong to the button or link that has the focus
      if ((name === 'space' || name === 'enter') && event.target instanceof HTMLElement && event.target.closest('button, a, summary, [role="tab"]')) return;
      event.preventDefault();
      handler(event);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [enabled]);
}

/** ⌘ on a Mac, Ctrl elsewhere. */
export const MOD_KEY = typeof navigator !== 'undefined' && /mac|iphone|ipad/i.test(navigator.platform || navigator.userAgent) ? '⌘' : 'Ctrl';
