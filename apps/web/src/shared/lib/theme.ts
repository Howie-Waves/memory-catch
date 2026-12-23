import { useCallback, useSyncExternalStore } from 'react';

export type ThemePreference = 'system' | 'light' | 'dark';
const KEY = 'memory-catch.theme';
const listeners = new Set<() => void>();

export function loadTheme(): ThemePreference {
  const value = typeof localStorage !== 'undefined' ? localStorage.getItem(KEY) : null;
  return value === 'light' || value === 'dark' ? value : 'system';
}

export function applyTheme(theme: ThemePreference): void {
  if (theme === 'system') document.documentElement.removeAttribute('data-theme');
  else document.documentElement.setAttribute('data-theme', theme);
  localStorage.setItem(KEY, theme);
  for (const listener of listeners) listener();
}

/** The chosen look, shared by every control that shows or changes it. */
export function useTheme(): { theme: ThemePreference; setTheme: (theme: ThemePreference) => void; dark: boolean } {
  const subscribe = useCallback((listener: () => void) => {
    listeners.add(listener);
    const system = window.matchMedia?.('(prefers-color-scheme: dark)');
    system?.addEventListener('change', listener);
    return () => {
      listeners.delete(listener);
      system?.removeEventListener('change', listener);
    };
  }, []);
  const theme = useSyncExternalStore(subscribe, loadTheme);
  const systemDark = useSyncExternalStore(subscribe, () => window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false);
  return { theme, setTheme: applyTheme, dark: theme === 'dark' || (theme === 'system' && systemDark) };
}
