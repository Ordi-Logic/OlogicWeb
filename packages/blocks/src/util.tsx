import type { ReactNode } from 'react';
import type { RenderContext } from './types';

/** Message visible dans l'éditeur seulement. */
export function Placeholder({ ctx, children }: { ctx: RenderContext; children: ReactNode }) {
  return ctx.mode === 'edit' ? <div className="ol-placeholder">{children}</div> : null;
}

export const pageHref = (p: { slug: string; isHome: boolean }) => (p.isHome ? '/' : `/${p.slug}`);

export function formatDate(iso: string | null, language: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString(language, { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });
}

export const columnsStyle = (n: number) => ({ '--cols': n }) as React.CSSProperties;
