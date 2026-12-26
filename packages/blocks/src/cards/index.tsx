import { createT } from '@ologic/shared';
import { msg } from '@ologic/shared';
import { z } from 'zod';
import { zHref, zImage } from '@ologic/shared';
import { defineBlock } from '../types';
import { columnsStyle, Placeholder, imageProps, gridSizes } from '../util';

const zItem = z.object({
  image: zImage.default(''),
  title: z.string().max(200).default(''),
  text: z.string().max(2000).default(''),
  linkLabel: z.string().max(100).default(''),
  href: zHref.default(''),
});
const empty = { image: '', title: '', text: '', linkLabel: '', href: '' };

export const cards = defineBlock({
  type: 'cards',
  label: 'Cartes / Atouts',
  icon: 'LayoutGrid',
  description: 'Services, avantages ou tarifs en colonnes',
  schema: z.object({
    items: z.array(zItem).max(48).default([]),
    columns: z.number().int().min(1).max(4).default(3),
    variant: z.enum(['filled', 'outline']).default('filled'),
    align: z.enum(['left', 'center']).default('left'),
  }),
  defaults: {
    items: ['Premier atout', 'Deuxième atout', 'Troisième atout'].map((title) => ({ ...empty, title, text: 'Décrivez-le en quelques mots.' })),
    columns: 3,
    variant: 'filled',
    align: 'left',
  },
  defaultSpan: 12,
  fields: [
    {
      key: 'items', label: 'Cartes', kind: 'items', itemLabel: 'Carte', empty,
      fields: [
        { key: 'image', label: 'Image', kind: 'image' },
        { key: 'title', label: 'Titre', kind: 'text' },
        { key: 'text', label: 'Texte', kind: 'textarea' },
        { key: 'linkLabel', label: 'Texte du lien', kind: 'text' },
        { key: 'href', label: 'Lien', kind: 'link' },
      ],
    },
    { key: 'columns', label: 'Colonnes', kind: 'number', min: 1, max: 4 },
    { key: 'variant', label: 'Style', kind: 'select', options: [{ value: 'filled', label: 'Fond' }, { value: 'outline', label: 'Contour' }] },
    { key: 'align', label: 'Alignement', kind: 'select', options: [{ value: 'left', label: 'À gauche' }, { value: 'center', label: 'Centré' }] },
  ],
  render: ({ props, ctx }) => {
    const t = createT(ctx.lang);
    const items = props.items.filter((i) => i.title || i.text || i.image);
    if (!items.length) return <Placeholder ctx={ctx} text={msg('Ajoutez une carte dans le panneau Contenu')} />;
    return (
      <div className={`ol-cards ol-cards-${props.variant} ol-cards-${props.align}`} style={columnsStyle(props.columns)}>
        {items.map((i, n) => (
          <article key={n} className="ol-card">
            {i.image && <img {...imageProps(ctx, i.image, gridSizes(props.columns))} alt="" loading="lazy" />}
            <div className="ol-card-body">
              {i.title && <h3>{i.title}</h3>}
              {i.text && <p className="ol-card-text">{i.text}</p>}
              {i.href && <a href={i.href}>{i.linkLabel || t('En savoir plus')}</a>}
            </div>
          </article>
        ))}
      </div>
    );
  },
});
