import { msg } from '@ologic/shared';
import { z } from 'zod';
import { defineBlock } from '../types';
import { columnsStyle, Placeholder, imageProps, gridSizes } from '../util';

export const datalist = defineBlock({
  type: 'datalist',
  label: 'Liste de données',
  icon: 'Database',
  description: 'Collection personnalisée ou API externe',
  schema: z.object({
    display: z.enum(['cards', 'list', 'table']).default('cards'),
    columns: z.number().int().min(1).max(6).default(3),
    emptyText: z.string().max(300).default('Aucun élément à afficher.'),
    titleLabel: z.string().max(100).default('Nom'),
    textLabel: z.string().max(100).default('Description'),
    metaLabel: z.string().max(100).default('Détail'),
  }),
  defaults: { display: 'cards', columns: 3, emptyText: 'Aucun élément à afficher.', titleLabel: 'Nom', textLabel: 'Description', metaLabel: 'Détail' },
  defaultSpan: 12,
  fields: [
    { key: 'display', label: 'Présentation', kind: 'select', options: [{ value: 'cards', label: 'Cartes' }, { value: 'list', label: 'Liste' }, { value: 'table', label: 'Tableau' }] },
    { key: 'columns', label: 'Colonnes', kind: 'number', min: 1, max: 6, when: { key: 'display', is: 'cards' } },
    { key: 'titleLabel', label: 'En-tête : titre', kind: 'text', when: { key: 'display', is: 'table' } },
    { key: 'textLabel', label: 'En-tête : texte', kind: 'text', when: { key: 'display', is: 'table' } },
    { key: 'metaLabel', label: 'En-tête : détail', kind: 'text', when: { key: 'display', is: 'table' } },
    { key: 'emptyText', label: 'Message si vide', kind: 'text' },
  ],
  bindsList: true,
  bindable: [
    { key: 'title', label: 'Titre', kind: 'text' },
    { key: 'text', label: 'Texte', kind: 'html' },
    { key: 'meta', label: 'Détail', kind: 'text' },
    { key: 'image', label: 'Image', kind: 'image' },
    { key: 'link', label: 'Lien', kind: 'link' },
  ],
  render: ({ props, ctx, rows }) => {
    if (!rows) return <Placeholder ctx={ctx} text={msg('Choisissez une source dans le panneau Données')} />;
    if (!rows.length) return <p className="ol-empty">{props.emptyText}</p>;
    const name = (r: Record<string, string>) => (r.link ? <a href={r.link}>{r.title || r.link}</a> : r.title);
    if (props.display === 'table') {
      const has = (k: string) => rows.some((r) => r[k]);
      return (
        <div className="ol-table-wrap">
          <table>
            <thead><tr><th>{props.titleLabel}</th>{has('text') && <th>{props.textLabel}</th>}{has('meta') && <th>{props.metaLabel}</th>}</tr></thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={i}><td>{name(r)}</td>{has('text') && <td dangerouslySetInnerHTML={{ __html: r.text ?? '' }} />}{has('meta') && <td>{r.meta}</td>}</tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    }
    return (
      <div className={props.display === 'cards' ? 'ol-cards' : 'ol-list'} style={columnsStyle(props.columns)}>
        {rows.map((r, i) => (
          <article key={i} className="ol-card">
            {r.image && <img {...imageProps(ctx, r.image, gridSizes(3))} alt="" loading="lazy" />}
            <div className="ol-card-body">
              {(r.title || r.link) && <h3>{name(r)}</h3>}
              {r.meta && <p className="ol-meta">{r.meta}</p>}
              {r.text && <div className="ol-text" dangerouslySetInnerHTML={{ __html: r.text }} />}
            </div>
          </article>
        ))}
      </div>
    );
  },
});
