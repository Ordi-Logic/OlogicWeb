import type { BlockDefinition } from './types';

export type Vars = Record<string, string>;

const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Remplace `{{nom}}`. Une variable inconnue reste telle quelle, pour que la faute de frappe se voie. */
export const fillVars = (text: string, vars: Vars, html = false): string =>
  text.replace(/\{\{\s*([a-z][a-z0-9_]*)\s*\}\}/g, (found, name: string) => (Object.hasOwn(vars, name) ? (html ? escape(vars[name]).replace(/\r?\n/g, '<br>') : vars[name]) : found));

/** Valeurs des variables de date; `timeZone` vide : fuseau de la machine qui affiche. */
export function dateVars(language: string, timeZone: string, now = new Date()): Vars {
  const format = (options: Intl.DateTimeFormatOptions) => now.toLocaleString(language, { ...options, timeZone: timeZone || undefined });
  return {
    date: format({ year: 'numeric', month: 'long', day: 'numeric' }),
    heure: format({ hour: '2-digit', minute: '2-digit' }),
    jour: format({ weekday: 'long' }),
    mois: format({ month: 'long' }),
    annee: format({ year: 'numeric' }),
  };
}

/** Variables d'un article; `page` y désigne son titre. */
export function fillPost<P extends { title: string; excerpt: string; html?: string }>(post: P, vars: Vars): P {
  const title = fillVars(post.title, vars);
  const own = { ...vars, page: title };
  return { ...post, title, excerpt: fillVars(post.excerpt, own), ...(post.html === undefined ? {} : { html: fillVars(post.html, own, true) }) };
}

const TEXT_KINDS = new Set(['text', 'textarea', 'richtext']);

/** Applique les variables aux textes saisis d'un bloc; les liens, les images et les réglages ne changent pas. */
export function fillProps(def: BlockDefinition, props: Record<string, unknown>, vars: Vars): Record<string, unknown> {
  const html = new Set(def.htmlProps);
  const out = { ...props };
  const fill = (value: unknown, path: string) => (typeof value === 'string' ? fillVars(value, vars, html.has(path)) : value);
  for (const f of def.fields) {
    if (TEXT_KINDS.has(f.kind)) out[f.key] = fill(out[f.key], f.key);
    else if (f.kind === 'items' && Array.isArray(out[f.key]))
      out[f.key] = (out[f.key] as Record<string, unknown>[]).map((item) => ({ ...item, ...Object.fromEntries(f.fields.filter((s) => TEXT_KINDS.has(s.kind)).map((s) => [s.key, fill(item[s.key], `${f.key}.${s.key}`)])) }));
  }
  return out;
}
