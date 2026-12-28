import { msg } from '@ologic/shared';
import { z } from 'zod';
import { defineBlock } from '../types';
import { Placeholder } from '../util';

const zItem = z.object({ date: z.string().max(100).default(''), title: z.string().max(200).default(''), text: z.string().max(2000).default('') });
const empty = { date: '', title: '', text: '' };

export const timeline = defineBlock({
  type: 'timeline',
  label: 'Chronologie',
  icon: 'Milestone',
  description: 'Étapes datées sur une ligne verticale',
  schema: z.object({ items: z.array(zItem).max(100).default([]) }),
  defaults: { items: [] },
  defaultSpan: 12,
  bindsList: true,
  defaultLimit: 50,
  bindable: [
    { key: 'date', label: 'Repère', kind: 'text' },
    { key: 'title', label: 'Titre', kind: 'text' },
    { key: 'text', label: 'Texte', kind: 'text' },
  ],
  fields: [
    {
      key: 'items', label: 'Étapes', help: 'Ignorées quand le bloc est relié à une source (onglet Données).', kind: 'items', itemLabel: 'Étape', empty,
      fields: [
        { key: 'date', label: 'Repère', kind: 'text' },
        { key: 'title', label: 'Titre', kind: 'text' },
        { key: 'text', label: 'Texte', kind: 'textarea' },
      ],
    },
  ],
  render: ({ props, ctx, rows }) => {
    const items = (rows ? rows.map((r) => ({ ...empty, ...r })) : props.items).filter((i) => i.date || i.title || i.text);
    if (!items.length) return <Placeholder ctx={ctx} text={rows ? msg('Associez les champs dans l’onglet Données, ou vérifiez la source') : msg('Ajoutez une étape dans le panneau Contenu')} />;
    return (
      <ol className="ol-timeline">
        {items.map((i, n) => (
          <li key={n}>
            {i.date && <p className="ol-timeline-date">{i.date}</p>}
            {i.title && <h3>{i.title}</h3>}
            {i.text && <p className="ol-timeline-text">{i.text}</p>}
          </li>
        ))}
      </ol>
    );
  },
});
