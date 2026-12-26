import { createT } from '@ologic/shared';
import { z } from 'zod';
import { defineBlock } from '../types';
import { MenuLinks } from '../menu';

export const footer = defineBlock({
  type: 'footer',
  label: 'Pied de page',
  icon: 'PanelBottom',
  description: 'Coordonnées, liens et droits',
  schema: z.object({
    html: z.string().max(50000).default(''),
    menuId: z.string().max(64).default(''),
    copyright: z.string().max(300).default(''),
  }),
  defaults: { html: '<p>Votre entreprise<br>Votre adresse</p>', menuId: '', copyright: '© {annee} {site}' },
  defaultSpan: 12,
  htmlProps: ['html'],
  fields: [
    { key: 'html', label: 'Texte', kind: 'richtext' },
    { key: 'menuId', label: 'Menu', kind: 'menu' },
    { key: 'copyright', label: 'Mention de droits', kind: 'text', help: "{annee} et {site} sont remplacés par l'année courante et le nom du site." },
  ],
  render: ({ props, ctx }) => (
    <div className="ol-footer">
      <div className="ol-footer-main">
        {props.html && <div className="ol-text" dangerouslySetInnerHTML={{ __html: props.html }} />}
        {props.menuId && <nav aria-label={createT(ctx.lang)('Pied de page')}><MenuLinks menuId={props.menuId} ctx={ctx} /></nav>}
      </div>
      {props.copyright && <p className="ol-copyright">{props.copyright.replaceAll('{annee}', String(new Date().getFullYear())).replaceAll('{site}', ctx.siteName)}</p>}
    </div>
  ),
});
