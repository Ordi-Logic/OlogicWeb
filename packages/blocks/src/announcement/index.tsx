import { createT, msg, postPeriod, zHref } from '@ologic/shared';
import { z } from 'zod';
import { defineBlock } from '../types';
import { Placeholder } from '../util';

const LEVELS = ['info', 'warning', 'urgent'] as const;
const LEVEL_NAMES = { info: msg('Information'), warning: msg('Avertissement'), urgent: msg('Urgent') } as const;

export const announcement = defineBlock({
  type: 'announcement',
  label: 'Annonce',
  icon: 'Megaphone',
  description: 'Bandeau de message, avec dates de début et de fin',
  schema: z.object({
    title: z.string().max(200).default(''),
    text: z.string().max(2000).default(''),
    level: z.enum(LEVELS).default('info'),
    linkLabel: z.string().max(100).default(''),
    href: zHref.default(''),
    startDate: z.string().max(10).default(''),
    endDate: z.string().max(10).default(''),
  }),
  defaults: { title: '', text: 'Votre annonce ici.', level: 'info', linkLabel: '', href: '', startDate: '', endDate: '' },
  defaultSpan: 12,
  fields: [
    { key: 'title', label: 'Titre', kind: 'text' },
    { key: 'text', label: 'Texte', kind: 'textarea' },
    { key: 'level', label: 'Niveau', kind: 'select', options: [{ value: 'info', label: 'Information' }, { value: 'warning', label: 'Avertissement' }, { value: 'urgent', label: 'Urgent' }] },
    { key: 'linkLabel', label: 'Texte du lien', kind: 'text' },
    { key: 'href', label: 'Lien', kind: 'link' },
    { key: 'startDate', label: 'Afficher à partir du', kind: 'date', help: 'Vide : sans limite.' },
    { key: 'endDate', label: "Jusqu'au (inclus)", kind: 'date', help: 'Vide : sans limite.' },
  ],
  atDate: (props, today) => (postPeriod(props, today) === 'en-ligne' ? props : null),
  render: ({ props, ctx }) => {
    const hidden = postPeriod(props, ctx.today) !== 'en-ligne';
    if (hidden && ctx.mode !== 'edit') return null;
    if (!props.title && !props.text) return <Placeholder ctx={ctx} text={msg('Saisissez l’annonce dans le panneau Contenu')} />;
    return (
      <>
        {hidden && <Placeholder ctx={ctx} text={msg('Hors période : masqué sur le site')} />}
        <div className={`ol-announcement ol-announcement-${props.level}`} role="note">
          <span className="ol-sr-only">{createT(ctx.lang)(LEVEL_NAMES[props.level])} : </span>
          {props.title && <strong className="ol-announcement-title">{props.title}</strong>}
          {props.text && <p>{props.text}</p>}
          {props.linkLabel && props.href && <a href={props.href}>{props.linkLabel}</a>}
        </div>
      </>
    );
  },
});
