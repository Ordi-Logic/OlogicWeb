import { z } from 'zod';
import { defineBlock } from '../types';

export const search = defineBlock({
  type: 'search',
  label: 'Recherche',
  icon: 'Search',
  description: 'Recherche dans les pages et les articles',
  schema: z.object({
    placeholder: z.string().max(100).default('Rechercher…'),
    button: z.string().max(40).default('Rechercher'),
    align: z.enum(['left', 'center', 'right']).default('left'),
  }),
  defaults: { placeholder: 'Rechercher…', button: 'Rechercher', align: 'left' },
  defaultSpan: 4,
  fields: [
    { key: 'placeholder', label: 'Texte indicatif', kind: 'text' },
    { key: 'button', label: 'Texte du bouton', kind: 'text' },
    { key: 'align', label: 'Alignement', kind: 'select', options: [{ value: 'left', label: 'Gauche' }, { value: 'center', label: 'Centre' }, { value: 'right', label: 'Droite' }] },
  ],
  render: ({ props, blockId }) => (
    <form className={`ol-search ol-search-${props.align}`} method="get" action="/recherche" role="search">
      <label className="ol-hp" htmlFor={`${blockId}-q`}>Rechercher sur le site</label>
      <input id={`${blockId}-q`} type="search" name="q" placeholder={props.placeholder} maxLength={200} required />
      <button type="submit" className="ol-button ol-button-solid">{props.button || 'Rechercher'}</button>
    </form>
  ),
});
