// Apparence de l'administration (système, claire ou sombre), gardée dans ce navigateur. Sans rapport avec les thèmes du site.
import { useSyncExternalStore } from 'react';
import { local } from './storage';

export type AdminTheme = 'system' | 'light' | 'dark';
const KEY = 'ol-admin-theme';
const system = matchMedia('(prefers-color-scheme: dark)');
const listeners = new Set<() => void>();

export function storedTheme(): AdminTheme {
  const value = local.get(KEY);
  return value === 'light' || value === 'dark' ? value : 'system';
}

function apply(theme: AdminTheme) {
  if (theme === 'system') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = theme;
}

export function setTheme(theme: AdminTheme) {
  local.set(KEY, theme);
  apply(theme);
  listeners.forEach((l) => l());
}

apply(storedTheme());

function subscribe(listener: () => void) {
  listeners.add(listener);
  system.addEventListener('change', listener);
  return () => { listeners.delete(listener); system.removeEventListener('change', listener); };
}

export const useTheme = () => useSyncExternalStore(subscribe, storedTheme);
/** Vrai quand l'administration est affichée en sombre, pour les composants qui ne lisent pas la feuille de style. */
export const useDark = () => useSyncExternalStore(subscribe, () => storedTheme() === 'dark' || (storedTheme() === 'system' && system.matches));
