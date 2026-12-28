import { z } from 'zod';

// Sans génération de code à la volée, que la politique de sécurité (CSP) de l'administration interdit.
z.config({ jitless: true });

export const ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9-]{0,63}$/;
export const zId = z.string().regex(ID_RE, 'Identifiant invalide');

/** Identifiant court. N'utilise pas randomUUID, indisponible dans le navigateur hors HTTPS. */
export function newId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(9));
  return 'x' + Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Valeur CSS unique : ne peut ni fermer la déclaration ni charger une ressource. */
export const zCss = z
  .string()
  .max(200)
  .regex(/^[^;{}<>\\]*$/, 'Valeur CSS invalide')
  .refine((v) => !/url\s*\(|expression\s*\(|\/\*/i.test(v), 'Valeur CSS non permise');

/** Lien permis : chemin du site, ancre, http(s), courriel ou téléphone. */
export function isSafeHref(v: string): boolean {
  if (v === '') return true;
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f]/.test(v)) return false;
  return /^(\/(?!\/)|#|\?|https?:\/\/|mailto:|tel:)/i.test(v);
}
export const zHref = z.string().trim().max(2000).refine(isSafeHref, 'Lien invalide (ex. : /contact, https://…, mailto:…)');

export function isSafeImage(v: string): boolean {
  return v === '' || /^(\/(?!\/)|https?:\/\/)[^\s"'()\\<>]*$/i.test(v);
}
export const zImage = z.string().trim().max(2000).refine(isSafeImage, "Adresse d'image invalide");

/** Absent : visible de tous. */
export const zVisibility = z.enum(['public', 'members']).optional();

export const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*(?:\/[a-z0-9]+(?:-[a-z0-9]+)*)*$/;
export const RESERVED_SLUGS = ['admin', 'api', 'media', 'assets', 'articles', 'categories', 'forms', 'espace-membre', 'recherche', 'activite', 'sondages', 'courriels', 'robots.txt', 'sitemap.xml', 'fr', 'en'];

export function slugify(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
    .replace(/-+$/, '');
}

export const zStamps = {
  createdAt: z.string().default(''),
  updatedAt: z.string().default(''),
};
