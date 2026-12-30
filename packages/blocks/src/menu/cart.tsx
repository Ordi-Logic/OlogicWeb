import { createT } from '@ologic/shared';
import type { RenderContext } from '../types';
import { localHref } from '../util';

/** Lien vers le panier et nombre d'articles; rien sur le site tant qu'il est vide, un exemple dans l'éditeur. */
export function CartLink({ ctx }: { ctx: RenderContext }) {
  const t = createT(ctx.lang);
  const count = ctx.mode === 'edit' ? 1 : (ctx.cartCount ?? 0);
  if (!count) return null;
  return (
    <a className="ol-cart-link" href={localHref(ctx, '/boutique/panier')} aria-label={t('Panier : {count} article(s)', { count })} title={t('Panier')}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="9" cy="20" r="1.5" />
        <circle cx="18" cy="20" r="1.5" />
        <path d="M2 3h3l2.7 12h11l2.3-8H6" />
      </svg>
      <span className="ol-cart-count" aria-hidden="true">{count > 99 ? '99+' : count}</span>
    </a>
  );
}
