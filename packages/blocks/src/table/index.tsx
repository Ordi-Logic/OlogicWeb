import { createT } from '@ologic/shared';
import { msg } from '@ologic/shared';
import { z } from 'zod';
import { defineBlock } from '../types';
import { Placeholder } from '../util';

const SLOTS = Array.from({ length: 8 }, (_, i) => `c${i + 1}`);
const zColumn = z.object({ label: z.string().max(100).default(''), filter: z.boolean().default(false) });

export const table = defineBlock({
  type: 'table',
  label: 'Tableau',
  icon: 'Table',
  description: 'Données en colonnes, avec recherche, filtres et pages',
  schema: z.object({
    columns: z.array(zColumn).max(SLOTS.length).default([]),
    search: z.boolean().default(true),
    sortable: z.boolean().default(true),
    pageSize: z.number().int().min(0).max(100).default(10),
    striped: z.boolean().default(true),
    emptyText: z.string().max(300).default('Aucune donnée à afficher.'),
  }),
  defaults: { columns: [], search: true, sortable: true, pageSize: 10, striped: true, emptyText: 'Aucune donnée à afficher.' },
  defaultSpan: 12,
  fields: [
    { key: 'search', label: 'Champ de recherche', kind: 'toggle' },
    { key: 'sortable', label: 'Tri par clic sur les en-têtes', kind: 'toggle' },
    { key: 'pageSize', label: 'Lignes par page', kind: 'number', min: 0, max: 100, help: '0 pour tout afficher sur une page.' },
    { key: 'striped', label: 'Lignes alternées', kind: 'toggle' },
    { key: 'emptyText', label: 'Message si vide', kind: 'text', help: 'La source et les colonnes se choisissent dans l’onglet Données.' },
  ],
  bindsList: true,
  defaultLimit: 500,
  maxLimit: 1000,
  tableColumns: SLOTS.length,
  bindable: [...SLOTS.map((key, i) => ({ key, label: `Colonne ${i + 1}`, kind: 'text' as const })), { key: 'link', label: 'Lien sur la première colonne', kind: 'link' }],
  render: ({ props, ctx, rows }) => {
    const t = createT(ctx.lang);
    if (!rows) return <Placeholder ctx={ctx} text={msg('Choisissez une source dans l’onglet Données')} />;
    if (!rows.length) return <p className="ol-empty">{props.emptyText}</p>;
    const cols = SLOTS.flatMap((key, i) => (key in rows[0] ? [{ key, label: props.columns[i]?.label ?? '', filter: props.columns[i]?.filter ?? false }] : []));
    if (!cols.length) return <Placeholder ctx={ctx} text={msg('Choisissez les colonnes dans l’onglet Données')} />;
    const edit = ctx.mode === 'edit';
    const pages = props.pageSize ? Math.ceil(rows.length / props.pageSize) : 1;
    // Sur le site, toutes les lignes sont envoyées : le script les répartit en pages, et elles restent lisibles sans lui.
    const shown = edit && props.pageSize ? rows.slice(0, props.pageSize) : rows;
    const filters = cols.flatMap((c, i) => (c.filter ? [{ ...c, i, values: [...new Set(rows.map((r) => r[c.key]).filter(Boolean))].sort((a, b) => a.localeCompare(b, ctx.language, { numeric: true })) }] : []));
    return (
      <div className={`ol-datatable${props.striped ? ' ol-datatable-striped' : ''}${edit ? ' ol-datatable-preview' : ''}`} data-page-size={props.pageSize} data-sortable={props.sortable ? '' : undefined}>
        {(props.search || filters.length > 0) && (
          <div className="ol-table-tools">
            {props.search && <label>{t('Rechercher')}<input type="search" data-search /></label>}
            {filters.map((f) => (
              <label key={f.key}>{f.label || t('Colonne {n}', { n: f.i + 1 })}
                <select data-col={f.i} defaultValue=""><option value="">{t('Tous')}</option>{f.values.map((v) => <option key={v} value={v}>{v}</option>)}</select>
              </label>
            ))}
          </div>
        )}
        <div className="ol-table-wrap">
          <table>
            {cols.some((c) => c.label) && <thead><tr>{cols.map((c) => <th key={c.key} scope="col">{c.label}</th>)}</tr></thead>}
            <tbody>
              {shown.map((r, n) => (
                <tr key={n}>{cols.map((c, i) => <td key={c.key}>{i === 0 && r.link ? <a href={r.link}>{r[c.key] || r.link}</a> : r[c.key]}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="ol-table-count" role="status">{rows.length === 1 ? t('1 résultat') : t('{n} résultats', { n: rows.length })}</p>
        {pages > 1 && (
          <nav className="ol-table-pager" aria-label={t('Pages du tableau')}>
            <button type="button">{t('Précédent')}</button>
            <span>1 / {pages}</span>
            <button type="button">{t('Suivant')}</button>
          </nav>
        )}
      </div>
    );
  },
});
