export type ThemePreference = 'system' | 'light' | 'dark';
const KEY = 'memory-catch.theme';

export function loadTheme(): ThemePreference {
  const value = typeof localStorage !== 'undefined' ? localStorage.getItem(KEY) : null;
  return value === 'light' || value === 'dark' ? value : 'system';
}

export function applyTheme(theme: ThemePreference): void {
  if (theme === 'system') document.documentElement.removeAttribute('data-theme');
  else document.documentElement.setAttribute('data-theme', theme);
  localStorage.setItem(KEY, theme);
}
