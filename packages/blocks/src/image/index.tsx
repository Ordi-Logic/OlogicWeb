import { createT, msg } from '@ologic/shared';
import { z } from 'zod';
import { zHref, zImage } from '@ologic/shared';
import { defineBlock } from '../types';
import { columnsStyle, Placeholder, imageProps, gridSizes } from '../util';

export const zImageItem = z.object({
  src: zImage.default(''),
  alt: z.string().max(500).default(''),
  caption: z.string().max(500).default(''),
  href: zHref.default(''),
});

export const image = defineBlock({
  type: 'image',
  label: 'Images',
  icon: 'Image',
  description: 'Une image ou une galerie',
  schema: z.object({
    images: z.array(zImageItem).max(100).default([]),
    columns: z.number().int().min(1).max(6).default(3),
    ratio: z.enum(['auto', '1/1', '4/3', '3/2', '16/9', '3/4']).default('auto'),
    fit: z.enum(['cover', 'contain']).default('cover'),
    zoom: z.boolean().default(false),
  }),
  defaults: { images: [], columns: 3, ratio: 'auto', fit: 'cover', zoom: false },
  defaultSpan: 6,
  fields: [
    { key: 'images', label: 'Images', kind: 'images' },
    { key: 'columns', label: 'Colonnes de la galerie', kind: 'number', min: 1, max: 6 },
    { key: 'ratio', label: 'Proportions', kind: 'select', options: [{ value: 'auto', label: "D'origine" }, ...['1/1', '4/3', '3/2', '16/9', '3/4'].map((v) => ({ value: v, label: v.replace('/', ':') }))] },
    { key: 'fit', label: 'Cadrage', kind: 'select', options: [{ value: 'cover', label: 'Remplir le cadre' }, { value: 'contain', label: "Montrer toute l'image" }] },
    { key: 'zoom', label: 'Agrandir au clic', kind: 'toggle', help: 'Une image qui a un lien garde son lien.' },
  ],
  bindable: [
    { key: 'src', label: 'Image', kind: 'image' },
    { key: 'alt', label: 'Description de l’image', kind: 'text' },
    { key: 'caption', label: 'Légende', kind: 'text' },
    { key: 'href', label: 'Lien', kind: 'link' },
  ],
  applyRow: (props, row) => ({ ...props, images: [{ ...(props.images[0] ?? { src: '', alt: '', caption: '', href: '' }), ...row }] }),
  render: ({ props, ctx }) => {
    const items = props.images.filter((i) => i.src);
    if (!items.length) return <Placeholder ctx={ctx} text={msg('Ajoutez une image dans le panneau Contenu')} />;
    const style = props.ratio === 'auto' ? undefined : { aspectRatio: props.ratio, objectFit: props.fit };
    const figures = items.map((i, n) => {
      const img = <img {...imageProps(ctx, i.src, gridSizes(Math.min(props.columns, items.length)))} alt={i.alt} loading="lazy" style={style} />;
      return (
        <figure key={n} className="ol-figure">
          {i.href ? <a href={i.href}>{img}</a> : props.zoom ? (
            // Sans script, le lien ouvre simplement l'image.
            <a href={i.src} className="ol-zoom" data-caption={i.caption || undefined} aria-label={i.alt ? undefined : createT(ctx.lang)('Agrandir l’image')}>{img}</a>
          ) : img}
          {i.caption && <figcaption>{i.caption}</figcaption>}
        </figure>
      );
    });
    return items.length === 1 ? figures[0] : <div className="ol-cards ol-gallery" style={columnsStyle(props.columns)}>{figures}</div>;
  },
});
