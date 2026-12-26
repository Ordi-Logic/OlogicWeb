// Langue de l'administration : le choix gardé dans ce navigateur, sinon sa langue. Elle est fixée au chargement de la
// page, ce qui permet de traduire aussi les libellés définis hors des composants.
import { createT, langOf, translate, type Lang } from '@ologic/shared';

const KEY = 'ol-lang';
const stored = localStorage.getItem(KEY);
export const lang: Lang = stored === 'fr' || stored === 'en' ? stored : langOf(navigator.language);
document.documentElement.lang = lang;
export const tr = createT(lang);
/** Pour un texte venu des données (nom d'un modèle fourni, par exemple) : inconnu, il reste tel quel. */
export const trx = (text: string) => translate(lang, text);
/** Code de langue des dates et du tri. */
export const locale = lang === 'en' ? 'en-CA' : 'fr';

/** Mémorise le choix et recharge l'administration s'il change la langue affichée. */
export function setLang(next: Lang) {
  localStorage.setItem(KEY, next);
  if (next !== lang) location.reload();
}
