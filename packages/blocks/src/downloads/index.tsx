import { msg } from '@ologic/shared';
import { z } from 'zod';
import { zHref } from '@ologic/shared';
import { defineBlock, type RenderContext } from '../types';
import { Placeholder } from '../util';

const zItem = z.object({ file: zHref.default(''), title: z.string().max(200).default(''), description: z.string().max(1000).default('') });
const empty = { file: '', title: '', description: '' };

const formatSize = (n: number, language: string) => {
  const [value, unit] = n < 1024 ? [n, 'o'] : n < 1048576 ? [Math.round(n / 1024), 'Ko'] : [n / 1048576, 'Mo'];
  return `${value.toLocaleString(language, { maximumFractionDigits: 1 })} ${unit}`;
};

/** Nom, type et taille d'un fichier d'après son adresse ; la taille n'est connue que pour la médiathèque. */
function fileInfo(ctx: RenderContext, url: string) {
  const path = url.split(/[?#]/)[0];
  let name = path.slice(path.lastIndexOf('/') + 1);
  try {
    name = decodeURIComponent(name);
  } catch {
    // Adresse mal encodée : on l'affiche telle quelle.
  }
  const id = /^\/media\/([A-Za-z0-9-]+)\//.exec(path)?.[1];
  const size = id ? ctx.files?.[id] : undefined;
  const type = /\.([a-z0-9]{1,5})$/i.exec(name)?.[1].toUpperCase();
  return { name, details: [type, size === undefined ? '' : formatSize(size, ctx.language)].filter(Boolean).join(', ') };
}

export const downloads = defineBlock({
  type: 'downloads',
  label: 'Documents à télécharger',
  icon: 'FileDown',
  description: 'Fichiers PDF, bureautiques ou ZIP',
  schema: z.object({ items: z.array(zItem).max(100).default([]) }),
  defaults: { items: [] },
  defaultSpan: 12,
  bindsList: true,
  defaultLimit: 50,
  bindable: [
    { key: 'file', label: 'Fichier', kind: 'link' },
    { key: 'title', label: 'Titre', kind: 'text' },
    { key: 'description', label: 'Description', kind: 'text' },
  ],
  fields: [
    { key: 'items', label: 'Documents', help: 'Ignorés quand le bloc est relié à une source (onglet Données).', kind: 'items', itemLabel: 'Document', empty, fields: [{ key: 'file', label: 'Fichier', kind: 'file' }, { key: 'title', label: 'Titre', kind: 'text' }, { key: 'description', label: 'Description', kind: 'textarea' }] },
  ],
  render: ({ props, ctx, rows }) => {
    const items = (rows ? rows.map((r) => ({ ...empty, ...r })) : props.items).filter((i) => i.file);
    if (!items.length) return <Placeholder ctx={ctx} text={rows ? msg('Associez le champ Fichier dans l’onglet Données, ou vérifiez la source') : msg('Ajoutez un document dans le panneau Contenu')} />;
    return (
      <ul className="ol-downloads">
        {items.map((i, n) => {
          const { name, details } = fileInfo(ctx, i.file);
          return (
            <li key={n}>
              <a href={i.file} download>{i.title || name}</a>
              {details && <span className="ol-meta"> ({details})</span>}
              {i.description && <p>{i.description}</p>}
            </li>
          );
        })}
      </ul>
    );
  },
});
