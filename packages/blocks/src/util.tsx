import { IMAGE_WIDTHS, prefixed, translate, type Msg, type Params } from '@ologic/shared';
import type { RenderContext } from './types';

/** Message visible dans l'éditeur seulement. */
export function Placeholder({ ctx, text, params }: { ctx: RenderContext; text: Msg; params?: Params }) {
  return ctx.mode === 'edit' ? <div className="ol-placeholder">{translate(ctx.editorLang ?? ctx.lang, text, params)}</div> : null;
}

export const pageHref = (p: { slug: string; isHome: boolean; href?: string }) => p.href ?? (p.isHome ? '/' : `/${p.slug}`);
/** Chemin du site dans la langue affichée. */
export const localHref = (ctx: Pick<RenderContext, 'base'>, path: string) => prefixed(ctx.base, path);

export function formatDate(iso: string | null, language: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString(language, { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });
}

/** Jour `AAAA-MM-JJ` au début d'une date saisie ou reçue d'une source; vide si elle n'existe pas. */
export function day(value: string): string {
  const found = /^\d{4}-\d{2}-\d{2}(?![\d])/.exec(value)?.[0];
  if (!found) return '';
  const date = new Date(`${found}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(found) ? found : '';
}

export const formatTime = (time: string, language: string) => {
  const date = new Date(`1970-01-01T${time}:00Z`);
  return Number.isNaN(date.getTime()) ? time : date.toLocaleTimeString(language, { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' });
};

/** « 19 h 00 – 21 h 00 », ou l'heure de début seule. */
export const formatTimes = (time: string, endTime: string | undefined, language: string) =>
  [time, time && endTime].flatMap((t) => (t ? [formatTime(t, language)] : [])).join(' – ');

export const columnsStyle = (n: number) => ({ '--cols': n }) as React.CSSProperties;

/**
 * Attributs d'une image de la médiathèque : variantes selon la largeur d'écran et dimensions, qui évitent les sauts de
 * mise en page. Les autres images ne reçoivent que leur adresse.
 */
export function imageProps(ctx: RenderContext, src: string, sizes: string) {
  const id = /^\/media\/([A-Za-z0-9-]+)\/[^?#]*$/.exec(src)?.[1];
  const size = id ? ctx.images?.[id] : undefined;
  if (!size) return { src };
  const [width, height] = size;
  const candidates = IMAGE_WIDTHS.filter((w) => w < width).map((w) => `${src}?w=${w} ${w}w`);
  // Au-delà de la plus grande variante, l'original (jusqu'à 15 Mo) n'est pas proposé.
  if (width <= IMAGE_WIDTHS[IMAGE_WIDTHS.length - 1]) candidates.push(`${src} ${width}w`);
  return { src, srcSet: candidates.join(', '), sizes, width, height };
}

/** Largeur approximative d'une image placée dans une grille de `columns` colonnes. */
export const gridSizes = (columns: number) => `(max-width: 700px) 100vw, ${Math.ceil(100 / columns)}vw`;
