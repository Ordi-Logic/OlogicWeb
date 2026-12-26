import { createT, LANG_NAMES } from '@ologic/shared';
import { z } from 'zod';
import { defineBlock } from '../types';
import { Placeholder } from '../util';

export const language = defineBlock({
  type: 'language',
  label: 'Sélecteur de langue',
  icon: 'Languages',
  description: 'Passe d’une langue à l’autre sur un site bilingue',
  schema: z.object({
    display: z.enum(['names', 'codes']).default('names'),
    align: z.enum(['left', 'center', 'right']).default('left'),
  }),
  defaults: { display: 'names', align: 'left' },
  defaultSpan: 3,
  fields: [
    { key: 'display', label: 'Affichage', kind: 'select', options: [{ value: 'names', label: 'Noms des langues' }, { value: 'codes', label: 'Codes (FR, EN)' }] },
    { key: 'align', label: 'Alignement', kind: 'select', options: [{ value: 'left', label: 'Gauche' }, { value: 'center', label: 'Centre' }, { value: 'right', label: 'Droite' }] },
  ],
  render: ({ props, ctx }) => {
    if (!ctx.alternates?.length) return ctx.mode === 'edit' ? <Placeholder ctx={ctx} text="Sélecteur de langue : visible sur le site publié quand il est bilingue" /> : null;
    return (
      <nav className={`ol-lang ol-lang-${props.align}`} aria-label={createT(ctx.lang)('Langue')}>
        <ul>
          {ctx.alternates.map((a) => (
            <li key={a.lang}>
              <a href={a.href} hrefLang={a.lang} lang={a.lang} aria-current={a.current ? 'true' : undefined} title={LANG_NAMES[a.lang]}>
                {props.display === 'codes' ? a.lang.toUpperCase() : LANG_NAMES[a.lang]}
              </a>
            </li>
          ))}
        </ul>
      </nav>
    );
  },
});
