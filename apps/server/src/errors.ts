import { createT, translate, type Lang, type Params, type T } from '@ologic/shared';

/** Paramètres d'un message; une fonction quand ils sont eux-mêmes à traduire. */
export type ErrorParams = Params | ((t: T, lang: Lang) => Params);

export class HttpError extends Error {
  /** Le message est le texte français, traduit à l'envoi avec `localized`. */
  constructor(public statusCode: number, private key: string, public details?: unknown, private params?: ErrorParams) {
    super(format('fr', key, params));
  }
  localized(lang: Lang): string {
    return format(lang, this.key, this.params);
  }
}
const format = (lang: Lang, key: string, params?: ErrorParams) => translate(lang, key, typeof params === 'function' ? params(createT(lang), lang) : params);

export const notFound = (what: 'Élément' | 'Activité' | 'Inscription' | 'Page' | 'Article' | 'Formulaire' | 'Réponse' | 'Commentaire' | 'Redirection' | 'Utilisateur' | 'Révision' | 'Fichier' | 'Dossier' | 'Collection' | 'Document' | 'Sauvegarde' | 'Élément de la corbeille' | 'Modèle' | 'Sondage' | 'Produit' | 'Commande' | 'Code promo' | 'Conversation' | 'Configuration d’IA' = 'Élément') =>
  new HttpError(404, '{what} introuvable', undefined, (t) => ({ what: t(what) }));

/** Exécute les opérations une à la fois : utile aux règles qui portent sur plusieurs documents. */
export function createLock() {
  let tail: Promise<unknown> = Promise.resolve();
  return <T>(fn: () => Promise<T>): Promise<T> => {
    const run = tail.then(fn, fn);
    tail = run.catch(() => undefined);
    return run;
  };
}
