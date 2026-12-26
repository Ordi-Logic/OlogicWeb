import { createT } from '@ologic/shared';
import { msg } from '@ologic/shared';
import { z } from 'zod';
import { postsIn } from '../categories';
import { defineBlock } from '../types';
import { columnsStyle, formatDate, Placeholder, imageProps, gridSizes, localHref } from '../util';

export const articles = defineBlock({
  type: 'articles',
  label: 'Articles',
  icon: 'Newspaper',
  description: 'Derniers articles publiés',
  schema: z.object({
    display: z.enum(['cards', 'list', 'titles']).default('cards'),
    limit: z.number().int().min(1).max(50).default(6),
    columns: z.number().int().min(1).max(4).default(3),
    category: z.string().max(80).default(''),
    showImage: z.boolean().default(true),
    showExcerpt: z.boolean().default(true),
    showDate: z.boolean().default(true),
    paginate: z.boolean().default(false),
  }),
  defaults: { display: 'cards', limit: 6, columns: 3, category: '', showImage: true, showExcerpt: true, showDate: true, paginate: false },
  defaultSpan: 12,
  fields: [
    { key: 'display', label: 'Présentation', kind: 'select', options: [{ value: 'cards', label: 'Cartes' }, { value: 'list', label: 'Liste' }, { value: 'titles', label: 'Titres seulement' }] },
    { key: 'columns', label: 'Colonnes', kind: 'number', min: 1, max: 4, when: { key: 'display', is: 'cards' } },
    { key: 'limit', label: "Nombre d'articles", kind: 'number', min: 1, max: 50 },
    { key: 'category', label: 'Catégorie', kind: 'category' },
    { key: 'showImage', label: "Afficher l'image", kind: 'toggle' },
    { key: 'showExcerpt', label: 'Afficher le résumé', kind: 'toggle' },
    { key: 'showDate', label: 'Afficher la date', kind: 'toggle' },
    { key: 'paginate', label: 'Pagination', kind: 'toggle' },
  ],
  render: ({ props, ctx }) => {
    const t = createT(ctx.lang);
    const all = props.category ? postsIn(ctx, props.category) : ctx.posts;
    const pages = Math.max(1, Math.ceil(all.length / props.limit));
    const page = props.paginate ? Math.min(ctx.pageNumber, pages) : 1;
    const shown = all.slice((page - 1) * props.limit, page * props.limit);
    if (!shown.length) return ctx.mode === 'edit' ? <Placeholder ctx={ctx} text={msg("Aucun article publié pour l'instant")} /> : <p className="ol-empty">{t("Aucun article pour l'instant.")}</p>;
    if (props.display === 'titles') return <ul className="ol-titles">{shown.map((p) => <li key={p._id}><a href={localHref(ctx, `/articles/${p.slug}`)}>{p.title}</a></li>)}</ul>;
    return (
      <>
        <div className={props.display === 'cards' ? 'ol-cards' : 'ol-list'} style={columnsStyle(props.columns)}>
          {shown.map((p) => (
            <article key={p._id} className="ol-card">
              {props.showImage && p.cover && <img {...imageProps(ctx, p.cover, gridSizes(3))} alt="" loading="lazy" />}
              <div className="ol-card-body">
                <h3><a href={localHref(ctx, `/articles/${p.slug}`)}>{p.title}</a></h3>
                {props.showDate && p.publishedAt && <time dateTime={p.publishedAt}>{formatDate(p.publishedAt, ctx.language)}</time>}
                {props.showExcerpt && p.excerpt && <p>{p.excerpt}</p>}
              </div>
            </article>
          ))}
        </div>
        {props.paginate && pages > 1 && (
          <nav className="ol-pagination" aria-label={t("Pages d'articles")}>
            {page > 1 && <a href={`?page=${page - 1}`} rel="prev">{t('Plus récents')}</a>}
            <span>{page} / {pages}</span>
            {page < pages && <a href={`?page=${page + 1}`} rel="next">{t('Plus anciens')}</a>}
          </nav>
        )}
      </>
    );
  },
});
