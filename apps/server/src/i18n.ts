// Langue d'une requête : celle de l'administration pour l'API (en-tête `Accept-Language`), celle du site pour les pages.
import type { IncomingMessage } from 'node:http';
import type { FastifyRequest } from 'fastify';
import { en, langOf, translate, type Lang } from '@ologic/shared';
import { getSettings } from './render/context';
import type { Store } from './store';

declare module 'node:http' {
  interface IncomingMessage {
    /** Préfixe de langue retiré de l'adresse (`/en/…`). */
    olLang?: Lang;
  }
}

/** `/en/adresse` devient `/adresse`, la langue notée sur la requête. L'API et l'administration n'ont pas de préfixe. */
export function stripLang(req: IncomingMessage): string {
  const url = req.url ?? '/';
  const match = /^\/(fr|en)(?=\/|\?|$)/.exec(url);
  if (!match) return url;
  const rest = `/${url.slice(match[0].length).replace(/^\/+/, '')}`;
  if (/^\/(api|admin|assets)(\/|\?|$)/.test(rest)) return url;
  req.olLang = match[1] as Lang;
  return rest;
}

export const headerLang = (req: FastifyRequest): Lang => langOf(req.headers['accept-language']);
export const siteLang = async (store: Store): Promise<Lang> => langOf((await getSettings(store)).language);
/** Langue de la page demandée : celle du préfixe de l'adresse, sinon celle du site. */
export const pageLang = async (store: Store, req: FastifyRequest): Promise<Lang> => req.raw.olLang ?? siteLang(store);
export const requestLang = async (store: Store, req: FastifyRequest): Promise<Lang> => (req.url.startsWith('/api') ? headerLang(req) : pageLang(store, req));

/** Traduit un message de validation; « libellé : valeur requise » ne traduit que sa fin. */
export function translateIssue(lang: Lang, message: string, path = ''): string {
  if (Object.hasOwn(en, message)) return translate(lang, message);
  const composed = /^(.*) : (valeur requise|nombre invalide|date invalide|choix invalide)$/.exec(message);
  if (composed) return lang === 'fr' ? message : `${composed[1]}: ${translate(lang, composed[2])}`;
  const duplicate = /^Identifiant en double : (.+)$/.exec(message);
  if (duplicate) return translate(lang, 'Identifiant en double : {id}', { id: duplicate[1] });
  // Message par défaut de Zod, en anglais : il n'est montré tel quel qu'en anglais.
  return lang === 'fr' && /^(Invalid|Too |Unrecognized)/.test(message) ? translate(lang, 'Valeur invalide ({path})', { path: path || '?' }) : message;
}
