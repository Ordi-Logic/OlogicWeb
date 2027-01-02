import { createT } from '@ologic/shared';
import { msg } from '@ologic/shared';
import { z } from 'zod';
import { defineBlock } from '../types';
import { zImageItem } from '../image';
import { Placeholder, imageProps } from '../util';

const empty = { src: '', alt: '', caption: '', href: '' };

export const carousel = defineBlock({
  type: 'carousel',
  label: 'Carrousel',
  icon: 'GalleryHorizontal',
  description: 'Images qui défilent, à la main ou automatiquement',
  schema: z.object({
    images: z.array(zImageItem).max(100).default([]),
    mode: z.enum(['manual', 'auto']).default('manual'),
    delay: z.number().int().min(2).max(30).default(5),
    ratio: z.enum(['1/1', '4/3', '3/2', '16/9', '21/9', '3/4']).default('16/9'),
    fit: z.enum(['cover', 'contain']).default('cover'),
  }),
  defaults: { images: [], mode: 'manual', delay: 5, ratio: '16/9', fit: 'cover' },
  defaultSpan: 12,
  fields: [
    { key: 'images', label: 'Images', kind: 'images' },
    { key: 'mode', label: 'Défilement', kind: 'select', options: [{ value: 'manual', label: 'Manuel' }, { value: 'auto', label: 'Automatique' }] },
    { key: 'delay', label: 'Durée par image (secondes)', kind: 'number', min: 2, max: 30, when: { key: 'mode', is: 'auto' } },
    { key: 'ratio', label: 'Proportions', kind: 'select', options: ['1/1', '4/3', '3/2', '16/9', '21/9', '3/4'].map((v) => ({ value: v, label: v.replace('/', ':') })) },
    { key: 'fit', label: 'Cadrage', kind: 'select', options: [{ value: 'cover', label: 'Remplir le cadre' }, { value: 'contain', label: "Montrer toute l'image" }] },
  ],
  bindable: [
    { key: 'src', label: 'Image', kind: 'image' },
    { key: 'alt', label: 'Description de l’image', kind: 'text' },
    { key: 'caption', label: 'Légende', kind: 'text' },
    { key: 'href', label: 'Lien', kind: 'link' },
  ],
  bindsList: true,
  render: ({ props, ctx, rows }) => {
    const t = createT(ctx.lang);
    const items = (rows ? rows.map((row) => ({ ...empty, ...row })) : props.images).filter((i) => i.src);
    if (!items.length) return <Placeholder ctx={ctx} text={msg('Ajoutez des images dans le panneau Contenu')} />;
    const several = items.length > 1;
    const style = { aspectRatio: props.ratio, objectFit: props.fit };
    return (
      <div
        className={`ol-carousel${ctx.mode === 'edit' ? ' ol-carousel-preview' : ''}`}
        role="group"
        aria-roledescription="carrousel"
        aria-label={t("Carrousel d'images")}
        data-autoplay={several && props.mode === 'auto' ? props.delay : undefined}
      >
        <div className="ol-carousel-track" tabIndex={several ? 0 : undefined}>
          {items.map((i, n) => {
            const img = <img {...imageProps(ctx, i.src, '100vw')} alt={i.alt} loading={n ? 'lazy' : undefined} style={style} />;
            return (
              <figure key={n} className="ol-figure ol-slide" role="group" aria-roledescription="diapositive" aria-label={`${n + 1} sur ${items.length}`}>
                {i.href ? <a href={i.href}>{img}</a> : img}
                {i.caption && <figcaption>{i.caption}</figcaption>}
              </figure>
            );
          })}
        </div>
        {several && (
          <div className="ol-carousel-controls">
            <button type="button" data-step="-1" aria-label={t('Image précédente')}>‹</button>
            <div className="ol-carousel-dots">
              {items.map((_, n) => <button key={n} type="button" data-slide={n} aria-label={t('Image {n}', { n: n + 1 })} aria-current={n ? undefined : 'true'} />)}
            </div>
            <button type="button" data-step="1" aria-label={t('Image suivante')}>›</button>
            {props.mode === 'auto' && <button type="button" className="ol-carousel-play">{t('Pause')}</button>}
          </div>
        )}
      </div>
    );
  },
});
