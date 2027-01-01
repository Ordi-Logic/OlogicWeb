// Protection du travail en cours : brouillon d'un formulaire, avertissement avant de le quitter et conflits d'enregistrement.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { useBlocker } from 'react-router';
import { ApiError } from '../api';
import { askChoice, confirmAction, showError } from '../ui';
import { tr } from '../i18n';

/* ---------- Brouillon ---------- */
type Stamped = { updatedAt?: string };

/**
 * Copie modifiable d'un document. `rev` change quand le brouillon est remplacé par une autre version : il sert de clé
 * aux champs qui gardent un état à eux. `load` adapte le document du serveur à la forme saisie.
 */
export function useDraft<S extends Stamped, D extends Stamped = S>(source: S, load: (s: S) => D = (s) => s as unknown as D) {
  const [state, set] = useState(() => {
    const d = load(source);
    return { d, base: d, rev: 0 };
  });
  const dirty = state.d !== state.base && JSON.stringify(state.d) !== JSON.stringify(state.base);
  // Une version plus récente est arrivée et rien n'est saisi : elle remplace l'ancienne.
  if (!dirty && (source.updatedAt ?? '') > (state.base.updatedAt ?? '')) {
    const d = load(source);
    set({ d, base: d, rev: state.rev + 1 });
  }
  return {
    d: state.d,
    rev: state.rev,
    dirty,
    setD: (next: D | ((d: D) => D)) => set((s) => ({ ...s, d: typeof next === 'function' ? (next as (d: D) => D)(s.d) : next })),
    /** Remplace une partie de la saisie, sans l'enregistrer, et rafraîchit les champs. */
    apply: (change: (d: D) => D) => set((s) => ({ ...s, d: change(s.d), rev: s.rev + 1 })),
    /** Après un enregistrement : ce qui a été saisi pendant l'envoi est gardé. */
    saved: (doc: S, sent: D) => {
      const fresh = load(doc);
      set((s) => ({ d: s.d === sent ? fresh : { ...s.d, updatedAt: fresh.updatedAt }, base: fresh, rev: s.rev }));
    },
    reload: (doc: S) => {
      const fresh = load(doc);
      set((s) => ({ d: fresh, base: fresh, rev: s.rev + 1 }));
    },
  };
}

/* ---------- Avant de quitter ---------- */
interface Entry { dirty: boolean; save?: () => void }
const entries = new Set<RefObject<Entry>>();
export const anyUnsaved = () => [...entries].some((e) => e.current.dirty);

/**
 * Signale une saisie non enregistrée, et ce que fait Ctrl+S. La fonction rendue l'oublie tout de suite, avant de
 * changer de page après une création ou une suppression.
 */
export function useUnsaved(dirty: boolean, save?: () => void) {
  const ref = useRef<Entry>({ dirty, save });
  useLayoutEffect(() => {
    ref.current = { dirty, save };
  });
  useEffect(() => {
    entries.add(ref);
    return () => void entries.delete(ref);
  }, []);
  return useCallback(() => {
    ref.current = { dirty: false };
  }, []);
}

/**
 * Fenêtre de saisie : confirmation avant de perdre ce qui a changé depuis son ouverture. `forget` sert avant de
 * changer de page après une création.
 */
export function useFormDialog(value: unknown, onClose: () => void, save: () => void) {
  const [initial] = useState(() => JSON.stringify(value));
  const dirty = JSON.stringify(value) !== initial;
  const forget = useUnsaved(dirty, save);
  return { close: () => void discard(dirty, onClose), forget };
}

/** Monté une seule fois : le routeur n'accepte qu'un bloqueur à la fois. */
export function UnsavedGuard() {
  const blocker = useBlocker(useCallback(({ currentLocation, nextLocation }: { currentLocation: { pathname: string }; nextLocation: { pathname: string } }) => currentLocation.pathname !== nextLocation.pathname && anyUnsaved(), []));
  useEffect(() => {
    if (blocker.state !== 'blocked') return;
    void confirmLeave().then((ok) => (ok ? blocker.proceed() : blocker.reset()));
  }, [blocker]);
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (anyUnsaved()) e.preventDefault(); };
    const keys = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.key.toLowerCase() !== 's') return;
      const forms = [...entries].map((x) => x.current).filter((x) => x.save);
      if (!forms.length) return;
      // Sans quoi le navigateur propose d'enregistrer la page sur le disque.
      e.preventDefault();
      if (!e.repeat) forms.filter((x) => x.dirty).forEach((x) => x.save!());
    };
    window.addEventListener('beforeunload', warn);
    window.addEventListener('keydown', keys);
    return () => {
      window.removeEventListener('beforeunload', warn);
      window.removeEventListener('keydown', keys);
    };
  }, []);
  return null;
}

export const confirmLeave = () => confirmAction({ title: tr('Quitter sans enregistrer?'), text: tr('Les modifications non enregistrées seront perdues.'), action: tr('Quitter'), danger: true });

/** Ferme une fenêtre de saisie, avec confirmation si quelque chose y a changé. */
export const discard = async (dirty: boolean, close: () => void) => {
  if (!dirty || (await confirmLeave())) close();
};

/* ---------- Conflits ---------- */
/** À l'échec d'un enregistrement : quelqu'un d'autre a peut-être changé le document entre-temps. */
export async function saveFailed(e: unknown, overwrite: (updatedAt: string) => void, reload: () => unknown) {
  const updatedAt = e instanceof ApiError && e.status === 409 ? e.details?.updatedAt : undefined;
  if (updatedAt === undefined) return showError(e);
  const choice = await askChoice({ title: tr('Modifié depuis son ouverture'), text: tr('Quelqu’un d’autre a enregistré ce contenu. Écraser remplace sa version par la vôtre; recharger affiche la sienne et abandonne vos modifications.'), action: tr('Écraser'), other: tr('Recharger'), danger: true });
  if (choice === 'ok') overwrite(updatedAt);
  else if (choice === 'other') await Promise.resolve(reload()).catch(showError);
}
