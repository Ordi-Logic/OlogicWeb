import { createT, msg, zHref } from '@ologic/shared';
import { z } from 'zod';
import { defineBlock } from '../types';
import { day, formatDate, formatTime, localHref, Placeholder } from '../util';

/** Millisecondes depuis 1970 d'un jour et d'une heure lus dans le fuseau du site. */
export function instantIn(date: string, time: string, timeZone?: string): number {
  const wall = Date.parse(`${date}T${/^([01]\d|2[0-3]):[0-5]\d$/.test(time) ? time : '00:00'}:00Z`);
  const format = new Intl.DateTimeFormat('en-US', { timeZone: timeZone || undefined, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' });
  const offset = (at: number) => {
    const p = Object.fromEntries(format.formatToParts(at).map((x) => [x.type, Number(x.value)]));
    return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - at;
  };
  // Deux passes : le décalage peut changer entre les deux instants (heure avancée).
  return wall - offset(wall - offset(wall));
}

export const countdown = defineBlock({
  type: 'countdown',
  label: 'Compte à rebours',
  icon: 'Timer',
  description: 'Temps restant avant une date ou la prochaine activité',
  schema: z.object({
    source: z.enum(['manual', 'activity']).default('manual'),
    title: z.string().max(200).default(''),
    date: z.string().max(40).default(''),
    time: z.string().max(10).default(''),
    place: z.string().max(200).default(''),
    href: zHref.default(''),
    doneText: z.string().max(500).default('C’est parti!'),
    buttonLabel: z.string().max(100).default(''),
    buttonHref: zHref.default(''),
  }),
  defaults: { source: 'manual', title: '', date: '', time: '', place: '', href: '', doneText: 'C’est parti!', buttonLabel: '', buttonHref: '' },
  defaultSpan: 12,
  bindable: [
    { key: 'title', label: 'Titre', kind: 'text' },
    { key: 'date', label: 'Date', kind: 'text' },
    { key: 'time', label: 'Heure', kind: 'text' },
    { key: 'place', label: 'Lieu', kind: 'text' },
    { key: 'href', label: 'Lien', kind: 'link' },
  ],
  fields: [
    { key: 'source', label: 'Compter jusqu’à', kind: 'select', options: [{ value: 'manual', label: 'Une date choisie' }, { value: 'activity', label: 'La prochaine activité' }] },
    { key: 'title', label: 'Titre', kind: 'text' },
    { when: { key: 'source', is: 'manual' }, key: 'date', label: 'Date', kind: 'date' },
    { when: { key: 'source', is: 'manual' }, key: 'time', label: 'Heure', help: 'Format 24 h, par exemple 19:30. Vide : au début de la journée.', kind: 'text' },
    { when: { key: 'source', is: 'manual' }, key: 'place', label: 'Lieu', kind: 'text' },
    { when: { key: 'source', is: 'manual' }, key: 'href', label: 'Lien', kind: 'link' },
    { key: 'doneText', label: 'Message une fois la date arrivée', kind: 'text' },
    { key: 'buttonLabel', label: 'Texte du bouton', kind: 'text' },
    { key: 'buttonHref', label: 'Lien du bouton', help: 'Vide : la page de la prochaine activité, le cas échéant.', kind: 'link' },
  ],
  render: ({ props, ctx }) => {
    const t = createT(ctx.lang);
    const now = Date.now();
    const fromActivity = props.source === 'activity';
    // La liste des activités n'est pas triée du plus proche au plus lointain.
    const next = fromActivity
      ? (ctx.activities ?? [])
          .map((a) => ({ a, at: instantIn(a.date, a.time, ctx.timeZone) }))
          .filter((x) => x.at > now)
          .sort((x, y) => x.at - y.at)[0]?.a
      : undefined;
    const target = fromActivity
      ? next && { name: next.title, date: next.date, time: next.time, place: next.place, href: localHref(ctx, `/activite/${next._id}`) }
      : day(props.date)
        ? { name: '', date: day(props.date), time: /^\d{2}:\d{2}$/.test(props.time) ? props.time : '', place: props.place, href: props.href }
        : undefined;
    if (!target) {
      if (!fromActivity) return <Placeholder ctx={ctx} text={msg('Choisissez la date dans le panneau Contenu')} />;
      return (
        <div className="ol-countdown">
          {props.title && <h3>{props.title}</h3>}
          <p>{t('Aucune activité à venir.')}</p>
        </div>
      );
    }
    const at = instantIn(target.date, target.time, ctx.timeZone);
    const days = Math.round((Date.parse(target.date) - Date.parse(ctx.today)) / 86_400_000);
    const left = at <= now ? props.doneText : days <= 0 ? t('Aujourd’hui') : days === 1 ? t('Dans 1 jour') : t('Dans {n} jours', { n: days });
    const link = props.buttonHref || target.href;
    return (
      <div className="ol-countdown">
        {props.title && <h3>{props.title}</h3>}
        {target.name && <p className="ol-countdown-name"><a href={target.href}>{target.name}</a></p>}
        {/* Le script du site remplace ce texte par les jours, heures et minutes. */}
        <p className="ol-countdown-time" data-countdown={at > now ? new Date(at).toISOString() : undefined} data-done={props.doneText}>{left}</p>
        <p className="ol-meta">
          <time dateTime={target.date}>{formatDate(target.date, ctx.language)}</time>
          {[target.time && formatTime(target.time, ctx.language), target.place].filter(Boolean).map((x) => ` · ${x}`).join('')}
        </p>
        {props.buttonLabel && <a className="ol-button ol-button-solid" href={link || '#'}>{props.buttonLabel}</a>}
      </div>
    );
  },
});
