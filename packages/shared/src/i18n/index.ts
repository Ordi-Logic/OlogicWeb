// Traduction de l'interface. Le texte français sert de clé; `en/` donne l'anglais, et une clé absente est une erreur de typage.
import { en } from './en';

export { en };

export const LANGS = ['fr', 'en'] as const;
export type Lang = (typeof LANGS)[number];
export const LANG_NAMES: Record<Lang, string> = { fr: 'Français', en: 'English' };
export type Msg = keyof typeof en;
export type Params = Record<string, string | number>;
export type T = (msg: Msg, params?: Params) => string;

/** Langue d'interface d'un code de langue ou d'un en-tête `Accept-Language`. */
export const langOf = (locale: string | null | undefined): Lang => (/^\s*en\b/i.test(locale ?? '') ? 'en' : 'fr');

/**
 * Traduit un texte qui n'est pas forcément connu (message de validation, nom d'un modèle fourni) : inconnu, il reste tel quel.
 * `{nom}` reçoit le paramètre du même nom; les variables `{{nom}}` des textes du site ne sont pas touchées.
 * Deux sens d'un même mot se distinguent par un suffixe, retiré à l'affichage : `Page|échantillon`.
 */
export function translate(lang: Lang, msg: string, params?: Params): string {
  const found = lang === 'en' && Object.hasOwn(en, msg) ? en[msg as Msg] : msg.replace(/\|[^|{}]*$/, '');
  return params ? found.replace(/(?<!\{)\{(\w+)\}(?!\})/g, (all, name: string) => (Object.hasOwn(params, name) ? String(params[name]) : all)) : found;
}
export const createT = (lang: Lang): T => (msg, params) => translate(lang, msg, params);
/** Marque un texte défini hors affichage, traduit plus tard. */
export const msg = (m: Msg) => m;
export * from './localize';
