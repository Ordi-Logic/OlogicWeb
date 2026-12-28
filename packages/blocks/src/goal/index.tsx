import { createT, msg, zHref } from '@ologic/shared';
import { z } from 'zod';
import { defineBlock } from '../types';
import { day, formatDate, Placeholder } from '../util';

const CURRENCIES = ['CAD', 'USD', 'EUR', 'none'] as const;
const MAX = 1_000_000_000;

/** Montant reçu d'une source : « 6 200,50 $ », « $6,200.50 » ou 6200.5; null s'il n'y a pas de nombre. */
export function parseAmount(value: string): number | null {
  let text = value.replace(/[^\d.,-]/g, '');
  const comma = text.lastIndexOf(',');
  const dot = text.lastIndexOf('.');
  // Avec les deux signes, le dernier marque les décimales; un signe répété sépare les milliers.
  if (comma >= 0 && dot >= 0) text = comma > dot ? text.replace(/\./g, '').replace(',', '.') : text.replace(/,/g, '');
  else if (comma >= 0) text = text.indexOf(',') === comma ? text.replace(',', '.') : text.replace(/,/g, '');
  else if (text.indexOf('.') !== dot) text = text.replace(/\./g, '');
  const n = Number(text);
  return /\d/.test(text) && Number.isFinite(n) ? Math.min(MAX, Math.max(0, n)) : null;
}

export const goal = defineBlock({
  type: 'goal',
  label: 'Jauge d’objectif',
  icon: 'Target',
  description: 'Progression d’une collecte ou d’une campagne',
  schema: z.object({
    title: z.string().max(200).default(''),
    current: z.number().min(0).max(MAX).default(0),
    target: z.number().min(0).max(MAX).default(1000),
    currency: z.enum(CURRENCIES).default('CAD'),
    unit: z.string().max(40).default(''),
    endDate: z.string().max(10).default(''),
    buttonLabel: z.string().max(100).default(''),
    buttonHref: zHref.default(''),
  }),
  defaults: { title: 'Notre objectif', current: 0, target: 1000, currency: 'CAD', unit: '', endDate: '', buttonLabel: '', buttonHref: '' },
  defaultSpan: 12,
  bindable: [
    { key: 'title', label: 'Titre', kind: 'text' },
    { key: 'current', label: 'Montant atteint', kind: 'text' },
    { key: 'target', label: 'Objectif', kind: 'text' },
  ],
  // Un montant illisible garde la valeur saisie dans le bloc.
  applyRow: (props, row) => ({
    ...props,
    title: row.title || props.title,
    current: parseAmount(row.current ?? '') ?? props.current,
    target: parseAmount(row.target ?? '') ?? props.target,
  }),
  fields: [
    { key: 'title', label: 'Titre', kind: 'text' },
    { key: 'current', label: 'Montant atteint', kind: 'number', min: 0, max: MAX },
    { key: 'target', label: 'Objectif', kind: 'number', min: 0, max: MAX },
    { key: 'currency', label: 'Devise', kind: 'select', options: [{ value: 'CAD', label: 'Dollar canadien' }, { value: 'USD', label: 'Dollar américain' }, { value: 'EUR', label: 'Euro' }, { value: 'none', label: 'Aucune (nombre)' }] },
    { when: { key: 'currency', is: 'none' }, key: 'unit', label: 'Unité', help: 'Par exemple : membres, inscriptions.', kind: 'text' },
    { key: 'endDate', label: "Jusqu'au (inclus)", kind: 'date', help: 'Vide : sans limite.' },
    { key: 'buttonLabel', label: 'Texte du bouton', kind: 'text' },
    { key: 'buttonHref', label: 'Lien du bouton', kind: 'link' },
  ],
  render: ({ props, ctx }) => {
    if (!(props.target > 0)) return <Placeholder ctx={ctx} text={msg('Indiquez un objectif dans le panneau Contenu')} />;
    const t = createT(ctx.lang);
    const amount = (n: number) =>
      props.currency === 'none'
        ? [n.toLocaleString(ctx.language), props.unit].filter(Boolean).join(' ')
        : n.toLocaleString(ctx.language, { style: 'currency', currency: props.currency, currencyDisplay: 'narrowSymbol', minimumFractionDigits: Number.isInteger(n) ? 0 : 2 });
    // Arrondi vers le bas : 100 % ne paraît qu'une fois l'objectif atteint.
    const percent = Math.floor((props.current / props.target) * 100);
    const end = day(props.endDate);
    const over = Boolean(end) && end < ctx.today;
    return (
      <div className="ol-goal">
        {props.title && <h3>{props.title}</h3>}
        <span className="ol-goal-bar" aria-hidden="true"><span style={{ width: `${Math.min(100, percent)}%` }} /></span>
        <p className="ol-goal-amounts">
          <strong>{t('{current} sur {target}', { current: amount(props.current), target: amount(props.target) })}</strong>
          <span>{percent.toLocaleString(ctx.language)} %</span>
        </p>
        {end && <p className="ol-meta">{over ? t('Campagne terminée') : t('Jusqu’au {date}', { date: formatDate(end, ctx.language) })}</p>}
        {!over && props.buttonLabel && <a className="ol-button ol-button-solid" href={props.buttonHref || '#'}>{props.buttonLabel}</a>}
      </div>
    );
  },
});
