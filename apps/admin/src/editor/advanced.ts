import { create } from 'zustand';
import { local } from '../storage';

const KEY = 'ol-editor-advanced';
/** Réglages techniques de l'éditeur (colonnes, CSS, données liées), cachés tant qu'on ne les demande pas. */
export const useAdvanced = create(() => ({ advanced: local.get(KEY) === '1' }));
export const setAdvanced = (advanced: boolean) => {
  local.set(KEY, advanced ? '1' : '0');
  useAdvanced.setState({ advanced });
};
