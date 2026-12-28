import { createT, msg, zHref, zImage } from '@ologic/shared';
import { z } from 'zod';
import { defineBlock } from '../types';
import { day, imageProps, Placeholder } from '../util';

const LEVELS = ['gold', 'silver', 'bronze'] as const;
type Level = (typeof LEVELS)[number];
const LEVEL_NAMES = { gold: msg('Or'), silver: msg('Argent'), bronze: msg('Bronze') } as const;
const LEVEL_OPTIONS = [{ value: 'gold', label: 'Or' }, { value: 'silver', label: 'Argent' }, { value: 'bronze', label: 'Bronze' }];

const zItem = z.object({
  name: z.string().max(200).default(''),
  logo: zImage.default(''),
  href: zHref.default(''),
  level: z.enum(LEVELS).default('gold'),
  endDate: z.string().max(10).default(''),
});
const empty = { name: '', logo: '', href: '', level: 'gold', endDate: '' };

/** Une source peut donner le niveau en français ou en anglais; inconnu, il vaut bronze. */
function levelOf(value: string): Level {
  const v = value.trim().toLowerCase();
  return v === 'or' || v === 'gold' ? 'gold' : v === 'argent' || v === 'silver' ? 'silver' : 'bronze';
}

/** Une date absente ou illisible ne met pas fin à la commandite. */
const expired = (item: { endDate?: string }, today: string) => {
  const end = day(item.endDate ?? '');
  return Boolean(end) && end < today;
};

export const sponsors = defineBlock({
  type: 'sponsors',
  label: 'Commanditaires',
  icon: 'Handshake',
  description: 'Logos des partenaires, classés par niveau',
  schema: z.object({
    items: z.array(zItem).max(100).default([]),
    showLevels: z.boolean().default(true),
  }),
  defaults: { items: [], showLevels: true },
  defaultSpan: 12,
  bindsList: true,
  defaultLimit: 50,
  bindable: [
    { key: 'name', label: 'Nom', kind: 'text' },
    { key: 'logo', label: 'Logo', kind: 'image' },
    { key: 'href', label: 'Lien', kind: 'link' },
    { key: 'level', label: 'Niveau', kind: 'text' },
    { key: 'endDate', label: 'Fin de la commandite', kind: 'text' },
  ],
  fields: [
    {
      key: 'items', label: 'Commanditaires', help: 'Ignorés quand le bloc est relié à une source (onglet Données). Le nom est nécessaire.', kind: 'items', itemLabel: 'Commanditaire', empty,
      fields: [
        { key: 'name', label: 'Nom', kind: 'text' },
        { key: 'logo', label: 'Logo', kind: 'image' },
        { key: 'href', label: 'Lien', kind: 'link' },
        { key: 'level', label: 'Niveau', kind: 'select', options: LEVEL_OPTIONS },
        { key: 'endDate', label: 'Fin de la commandite', kind: 'date' },
      ],
    },
    { key: 'showLevels', label: 'Afficher le nom des niveaux', kind: 'toggle' },
  ],
  atDate: (props, today) => ({ ...props, items: props.items.filter((i) => !expired(i, today)) }),
  selectRows: (_props, rows, today) => rows.filter((r) => !expired(r, today)),
  render: ({ props, ctx, rows }) => {
    const t = createT(ctx.lang);
    const source = rows ? rows.map((r) => ({ ...empty, ...r })) : props.items;
    const named = source.filter((i) => i.name);
    const current = named.filter((i) => !expired(i, ctx.today));
    const over = named.length - current.length;
    if (!current.length && !over) return <Placeholder ctx={ctx} text={rows ? msg('Associez le champ Nom dans l’onglet Données, ou vérifiez la source') : msg('Ajoutez un commanditaire dans le panneau Contenu')} />;
    return (
      <>
        {over > 0 && <Placeholder ctx={ctx} text={msg('Commandites terminées, masquées sur le site : {n}')} params={{ n: over }} />}
        {LEVELS.map((level) => {
          const items = current.filter((i) => levelOf(i.level) === level);
          if (!items.length) return null;
          return (
            <div key={level} className={`ol-sponsors ol-sponsors-${level}`}>
              {props.showLevels && <h3>{t(LEVEL_NAMES[level])}</h3>}
              <ul>
                {items.map((i, n) => {
                  const content = i.logo ? <img {...imageProps(ctx, i.logo, '240px')} alt={i.name} loading="lazy" /> : <span>{i.name}</span>;
                  return <li key={n}>{i.href ? <a href={i.href}>{content}</a> : content}</li>;
                })}
              </ul>
            </div>
          );
        })}
      </>
    );
  },
});
