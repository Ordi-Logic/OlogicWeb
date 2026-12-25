import { z } from 'zod';
import { zHref } from '@ologic/shared';
import { defineBlock } from '../types';

export const title = defineBlock({
  type: 'title',
  label: 'Titre',
  icon: 'Heading',
  description: 'Titre ou sous-titre de section',
  schema: z.object({
    text: z.string().max(500).default('Nouveau titre'),
    level: z.enum(['1', '2', '3', '4']).default('2'),
    subtitle: z.string().max(1000).default(''),
    href: zHref.default(''),
  }),
  defaults: { text: 'Nouveau titre', level: '2', subtitle: '', href: '' },
  defaultSpan: 12,
  fields: [
    { key: 'text', label: 'Texte', kind: 'textarea' },
    { key: 'level', label: 'Niveau', kind: 'select', options: ['1', '2', '3', '4'].map((v) => ({ value: v, label: `Titre ${v}` })), help: 'Un seul titre 1 par page.' },
    { key: 'subtitle', label: 'Texte sous le titre', kind: 'textarea' },
    { key: 'href', label: 'Lien', kind: 'link' },
  ],
  bindable: [
    { key: 'text', label: 'Texte', kind: 'text' },
    { key: 'subtitle', label: 'Texte sous le titre', kind: 'text' },
    { key: 'href', label: 'Lien', kind: 'link' },
  ],
  render: ({ props, ctx, blockId }) => {
    const Tag = `h${props.level}` as 'h1';
    const anchor = ctx.headings.find((h) => h.blockId === blockId)?.anchor;
    return (
      <>
        <Tag id={anchor}>{props.href ? <a href={props.href}>{props.text}</a> : props.text}</Tag>
        {props.subtitle && <p className="ol-subtitle">{props.subtitle}</p>}
      </>
    );
  },
});
