import { msg } from '@ologic/shared';
import { z } from 'zod';
import { zHref } from '@ologic/shared';
import { defineBlock } from '../types';
import { Placeholder } from '../util';

export const paragraph = defineBlock({
  type: 'paragraph',
  label: 'Paragraphe',
  icon: 'Pilcrow',
  description: 'Texte mis en forme, avec bouton optionnel',
  schema: z.object({
    html: z.string().max(500000).default(''),
    buttonLabel: z.string().max(100).default(''),
    buttonHref: zHref.default(''),
    buttonStyle: z.enum(['solid', 'outline']).default('solid'),
  }),
  defaults: { html: '<p>Votre texte ici.</p>', buttonLabel: '', buttonHref: '', buttonStyle: 'solid' },
  defaultSpan: 6,
  htmlProps: ['html'],
  fields: [
    { key: 'html', label: 'Texte', kind: 'richtext' },
    { key: 'buttonLabel', label: 'Texte du bouton', kind: 'text', help: 'Laissez vide pour ne pas afficher de bouton.' },
    { key: 'buttonHref', label: 'Lien du bouton', kind: 'link' },
    { key: 'buttonStyle', label: 'Style du bouton', kind: 'select', options: [{ value: 'solid', label: 'Plein' }, { value: 'outline', label: 'Contour' }] },
  ],
  bindable: [
    { key: 'html', label: 'Texte', kind: 'html' },
    { key: 'buttonLabel', label: 'Texte du bouton', kind: 'text' },
    { key: 'buttonHref', label: 'Lien du bouton', kind: 'link' },
  ],
  render: ({ props, ctx }) => (
    <>
      {props.html.replace(/<[^>]*>/g, '').trim() ? (
        <div className="ol-text" dangerouslySetInnerHTML={{ __html: props.html }} />
      ) : (
        !props.buttonLabel && <Placeholder ctx={ctx} text={msg('Paragraphe vide')} />
      )}
      {props.buttonLabel && <a className={`ol-button ol-button-${props.buttonStyle}`} href={props.buttonHref || '#'}>{props.buttonLabel}</a>}
    </>
  ),
});
