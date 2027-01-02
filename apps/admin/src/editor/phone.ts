import { useSyncExternalStore } from 'react';

const QUERY = '(max-width: 600px)';
const subscribe = (changed: () => void) => {
  const media = window.matchMedia(QUERY);
  media.addEventListener('change', changed);
  return () => media.removeEventListener('change', changed);
};
/** Écran de téléphone : l'aperçu prend la largeur d'un téléphone et se manipule au doigt. */
export const usePhone = () => useSyncExternalStore(subscribe, () => window.matchMedia(QUERY).matches);
