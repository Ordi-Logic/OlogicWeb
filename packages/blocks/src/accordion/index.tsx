import { msg } from '@ologic/shared';
import { z } from 'zod';
import { defineBlock } from '../types';
import { Placeholder } from '../util';

const zItem = z.object({ question: z.string().max(500).default(''), answer: z.string().max(20000).default('') });

export const accordion = defineBlock({
  type: 'accordion',
  label: 'Accordéon / FAQ',
  icon: 'ListCollapse',
  description: 'Questions et réponses dépliables',
  schema: z.object({
    items: z.array(zItem).max(100).default([]),
    single: z.boolean().default(false),
    openFirst: z.boolean().default(false),
  }),
  defaults: { items: [{ question: 'Votre question ?', answer: '<p>Votre réponse.</p>' }], single: false, openFirst: false },
  defaultSpan: 12,
  htmlProps: ['items.answer'],
  bindsList: true,
  defaultLimit: 50,
  bindable: [
    { key: 'question', label: 'Question', kind: 'text' },
    { key: 'answer', label: 'Réponse', kind: 'html' },
  ],
  fields: [
    { key: 'items', label: 'Questions', help: 'Ignorées quand le bloc est relié à une source (onglet Données).', kind: 'items', itemLabel: 'Question', empty: { question: '', answer: '' }, fields: [{ key: 'question', label: 'Question', kind: 'text' }, { key: 'answer', label: 'Réponse', kind: 'richtext' }] },
    { key: 'single', label: 'Une seule réponse ouverte à la fois', kind: 'toggle' },
    { key: 'openFirst', label: 'Ouvrir la première réponse', kind: 'toggle' },
  ],
  render: ({ props, ctx, blockId, rows }) => {
    const items = (rows ? rows.map((r) => ({ question: r.question ?? '', answer: r.answer ?? '' })) : props.items).filter((i) => i.question);
    if (!items.length) return <Placeholder ctx={ctx} text={rows ? msg('Associez le champ Question dans l’onglet Données, ou vérifiez la source') : msg('Ajoutez une question dans le panneau Contenu')} />;
    return (
      <div className="ol-accordion">
        {items.map((i, n) => (
          <details key={n} name={props.single ? `faq-${blockId}` : undefined} open={props.openFirst && n === 0}>
            <summary>{i.question}</summary>
            <div className="ol-text" dangerouslySetInnerHTML={{ __html: i.answer }} />
          </details>
        ))}
      </div>
    );
  },
});
