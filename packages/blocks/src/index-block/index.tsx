import { msg } from '@ologic/shared';
import { z } from 'zod';
import { defineBlock } from '../types';
import { pageHref, Placeholder } from '../util';

export const indexBlock = defineBlock({
  type: 'index',
  label: 'Index',
  icon: 'ListTree',
  description: 'Sommaire de la page ou liste des pages',
  schema: z.object({
    mode: z.enum(['toc', 'pages']).default('toc'),
    title: z.string().max(200).default(''),
    maxLevel: z.number().int().min(1).max(4).default(3),
    ordered: z.boolean().default(false),
  }),
  defaults: { mode: 'toc', title: 'Sommaire', maxLevel: 3, ordered: false },
  defaultSpan: 3,
  fields: [
    { key: 'mode', label: 'Contenu', kind: 'select', options: [{ value: 'toc', label: 'Sommaire de la page' }, { value: 'pages', label: 'Pages du site' }] },
    { key: 'title', label: "Titre de l'index", kind: 'text' },
    { key: 'maxLevel', label: 'Niveau de titre maximal', kind: 'number', min: 1, max: 4, when: { key: 'mode', is: 'toc' } },
    { key: 'ordered', label: 'Numéroter', kind: 'toggle' },
  ],
  render: ({ props, ctx }) => {
    const items =
      props.mode === 'toc'
        ? ctx.headings.filter((h) => h.level <= props.maxLevel).map((h) => ({ key: h.blockId, href: `#${h.anchor}`, text: h.text, level: h.level }))
        : ctx.pages.filter((p) => !p.untranslated).map((p) => ({ key: p._id, href: pageHref(p), text: p.title, level: 1 }));
    const min = Math.min(...items.map((i) => i.level));
    const List = props.ordered ? 'ol' : 'ul';
    return (
      <nav className="ol-index" aria-label={props.title || 'Index'}>
        {props.title && <p className="ol-index-title">{props.title}</p>}
        {items.length ? (
          <List>{items.map((i) => <li key={i.key} style={{ marginInlineStart: `${i.level - min}em` }}><a href={i.href}>{i.text}</a></li>)}</List>
        ) : (
          <Placeholder ctx={ctx} text={msg("Aucun élément pour l'instant")} />
        )}
      </nav>
    );
  },
});
