import { createT, formatMoney, msg, type ShopLayout } from '@ologic/shared';
import { z } from 'zod';
import { defineBlock, type ProductSummary, type RenderContext } from '../types';
import { localHref, Placeholder } from '../util';

/** Variante réduite d'une image de la médiathèque; une autre adresse reste telle quelle. */
export const productImage = (src: string, width: 480 | 960 | 1600) => (src.startsWith('/media/') && !src.includes('?') ? `${src}?w=${width}` : src);

/** Vignettes des produits, pour le catalogue et le bloc. */
export function ProductGrid({ products, ctx, columns = 3, layout = 'grid' }: { products: ProductSummary[]; ctx: RenderContext; columns?: number; layout?: ShopLayout }) {
  const t = createT(ctx.lang);
  return (
    <ul className={layout === 'list' ? 'ol-products ol-products-list' : 'ol-products'} style={{ '--cols': columns } as React.CSSProperties}>
      {products.map((p) => {
        const price = formatMoney(p.price, ctx.currency ?? 'CAD', ctx.language);
        return (
          <li key={p._id}>
            <a href={localHref(ctx, `/boutique/produit/${p.slug}`)}>
              {p.image ? <img src={productImage(p.image, 480)} alt="" loading="lazy" /> : <span className="ol-product-noimage" aria-hidden="true" />}
              <span className="ol-product-name">{p.name}</span>
              <span className="ol-product-price">{p.donation ? t('Montant libre') : p.varies ? t('À partir de {price}', { price }) : price}</span>
              {p.soldOut && <span className="ol-meta">{t('Épuisé')}</span>}
            </a>
          </li>
        );
      })}
    </ul>
  );
}

export const products = defineBlock({
  type: 'products',
  label: 'Produits',
  icon: 'ShoppingBag',
  description: 'Produits de la boutique, avec leur prix',
  schema: z.object({
    category: z.string().max(80).default(''),
    limit: z.number().int().min(1).max(100).default(12),
    layout: z.enum(['grid', 'list']).default('grid'),
    columns: z.number().int().min(1).max(6).default(3),
    emptyText: z.string().max(500).default('Aucun produit pour le moment.'),
  }),
  defaults: { category: '', limit: 12, layout: 'grid', columns: 3, emptyText: 'Aucun produit pour le moment.' },
  defaultSpan: 12,
  fields: [
    { key: 'category', label: 'Catégorie de produits', kind: 'text', help: 'Vide : toutes les catégories.' },
    { key: 'limit', label: 'Nombre de produits affichés', kind: 'number', min: 1, max: 100 },
    { key: 'layout', label: 'Présentation', kind: 'select', options: [{ value: 'grid', label: 'Cartes' }, { value: 'list', label: 'Liste' }] },
    { key: 'columns', label: 'Colonnes', kind: 'number', min: 1, max: 6 },
    { key: 'emptyText', label: 'Message si vide', kind: 'text' },
  ],
  render: ({ props, ctx }) => {
    const wanted = props.category.trim().toLowerCase();
    const found = (ctx.products ?? []).filter((p) => !wanted || p.category.toLowerCase() === wanted).slice(0, props.limit);
    if (!found.length) {
      if (ctx.mode === 'edit') return <Placeholder ctx={ctx} text={msg('Aucun produit publié : créez-en un dans « Boutique »')} />;
      return props.emptyText ? <p>{props.emptyText}</p> : null;
    }
    return <ProductGrid products={found} ctx={ctx} columns={props.columns} layout={props.layout} />;
  },
});
