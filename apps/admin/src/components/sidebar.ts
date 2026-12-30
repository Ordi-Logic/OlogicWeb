import { useState, useSyncExternalStore } from 'react';

const KEY = 'ol-admin-nav-mini';
// Sur un écran étroit, le menu passe au-dessus du contenu : la barre d'icônes n'y a pas de sens.
const narrow = matchMedia('(max-width: 860px)');
const subscribe = (listener: () => void) => {
  narrow.addEventListener('change', listener);
  return () => narrow.removeEventListener('change', listener);
};

/** Menu latéral réduit en barre d'icônes, choix gardé dans ce navigateur. */
export function useMiniSidebar() {
  const [mini, setMini] = useState(() => localStorage.getItem(KEY) === '1');
  const isNarrow = useSyncExternalStore(subscribe, () => narrow.matches);
  const toggle = () => {
    localStorage.setItem(KEY, mini ? '0' : '1');
    setMini(!mini);
  };
  return [mini && !isNarrow, toggle, isNarrow] as const;
}
