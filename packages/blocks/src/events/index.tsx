import { createT, msg, zHref } from '@ologic/shared';
import { z } from 'zod';
import { defineBlock } from '../types';
import { day, formatDate, formatTime, localHref, Placeholder } from '../util';
import { toIcs } from './ics';

const zItem = z.object({
  title: z.string().max(200).default(''),
  date: z.string().max(40).default(''),
  endDate: z.string().max(40).default(''),
  time: z.string().max(10).default(''),
  place: z.string().max(200).default(''),
  description: z.string().max(1000).default(''),
  href: zHref.default(''),
});
type Event = z.output<typeof zItem>;
const empty: Event = { title: '', date: '', endDate: '', time: '', place: '', description: '', href: '' };

type Shown = Partial<Event> & { signupHref?: string; full?: boolean };

/**
 * Événements à montrer, complets seulement : ceux à venir ou en cours, du plus proche au plus lointain, puis, sur
 * demande, les passés du plus récent au plus ancien.
 */
function listed<R extends Partial<Event>>(items: R[], today: string, showPast: boolean): (R & Event)[] {
  const all = items.flatMap((item) => {
    const e = { ...empty, ...item };
    const date = day(e.date);
    const end = day(e.endDate);
    return e.title && date ? [{ ...e, date, endDate: end > date ? end : '' }] : [];
  });
  const over = (e: Event) => (e.endDate || e.date) < today;
  const order = (a: Event, b: Event) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time);
  const coming = all.filter((e) => !over(e)).sort(order);
  return showPast ? [...coming, ...all.filter(over).sort((a, b) => order(b, a))] : coming;
}

export const events = defineBlock({
  type: 'events',
  label: 'Agenda',
  icon: 'CalendarDays',
  description: 'Événements triés par date, les passés masqués',
  schema: z.object({
    source: z.enum(['manual', 'activities']).default('manual'),
    items: z.array(zItem).max(200).default([]),
    limit: z.number().int().min(1).max(100).default(10),
    showPast: z.boolean().default(false),
    calendar: z.boolean().default(true),
    emptyText: z.string().max(500).default('Aucun événement à venir.'),
  }),
  defaults: { source: 'manual', items: [], limit: 10, showPast: false, calendar: true, emptyText: 'Aucun événement à venir.' },
  defaultSpan: 12,
  bindsList: true,
  defaultLimit: 100,
  maxLimit: 500,
  bindable: [
    { key: 'title', label: 'Titre', kind: 'text' },
    { key: 'date', label: 'Date', kind: 'text' },
    { key: 'endDate', label: 'Date de fin', kind: 'text' },
    { key: 'time', label: 'Heure', kind: 'text' },
    { key: 'place', label: 'Lieu', kind: 'text' },
    { key: 'description', label: 'Description', kind: 'text' },
    { key: 'href', label: 'Lien', kind: 'link' },
  ],
  fields: [
    { key: 'source', label: 'Origine des événements', help: 'Les activités se gèrent dans « Activités » et acceptent les inscriptions.', kind: 'select', options: [{ value: 'manual', label: 'Saisis dans le bloc' }, { value: 'activities', label: 'Activités (avec inscriptions)' }] },
    {
      when: { key: 'source', is: 'manual' },
      key: 'items', label: 'Événements', help: 'Ignorés quand le bloc est relié à une source (onglet Données). Le titre et la date sont nécessaires.', kind: 'items', itemLabel: 'Événement', empty,
      fields: [
        { key: 'title', label: 'Titre', kind: 'text' },
        { key: 'date', label: 'Date', kind: 'date' },
        { key: 'endDate', label: 'Date de fin', kind: 'date' },
        { key: 'time', label: 'Heure', kind: 'time' },
        { key: 'place', label: 'Lieu', kind: 'text' },
        { key: 'description', label: 'Description', kind: 'textarea' },
        { key: 'href', label: 'Lien', kind: 'link' },
      ],
    },
    { key: 'limit', label: "Nombre d'événements affichés", kind: 'number', min: 1, max: 100 },
    { key: 'showPast', label: 'Montrer les événements passés', kind: 'toggle' },
    { key: 'calendar', label: 'Proposer « Ajouter au calendrier »', kind: 'toggle' },
    { key: 'emptyText', label: 'Message si vide', kind: 'text' },
  ],
  atDate: (props, today) => ({ ...props, items: listed(props.items, today, props.showPast) }),
  selectRows: (props, rows, today) => listed(rows, today, props.showPast),
  render: ({ props, ctx, blockId, rows }) => {
    const activities = props.source === 'activities';
    const source: Shown[] = activities
      ? (ctx.activities ?? []).map(({ _id, signup, full, ...a }) => {
          const href = localHref(ctx, `/activite/${_id}`);
          return { ...a, href, full, signupHref: signup ? href : undefined };
        })
      : (rows ?? props.items);
    const items = listed(source, ctx.today, props.showPast).slice(0, props.limit);
    const t = createT(ctx.lang);
    // L'abonnement suit les changements de dates, contrairement au fichier d'un seul événement.
    const feed = `${ctx.base}/calendrier.ics`;
    const absolute = ctx.url ? new URL(feed, ctx.url) : null;
    const subscribe = activities && props.calendar && (
      <p className="ol-events-subscribe">
        <a href={absolute ? `webcal://${absolute.host}${feed}` : feed}>{t('S’abonner au calendrier')}</a>
        <span className="ol-meta"> {t('Google Agenda : ajoutez par URL l’adresse')} <a href={absolute?.href ?? feed}>{absolute?.href ?? feed}</a></span>
      </p>
    );
    if (!items.length) {
      if (ctx.mode === 'edit' && !source.length) return <Placeholder ctx={ctx} text={activities ? msg('Aucune activité : créez-en une dans « Activités »') : rows ? msg('Aucun événement à venir : vérifiez la source et les champs Titre et Date') : msg('Ajoutez un événement dans le panneau Contenu')} />;
      return <>{props.emptyText && <p>{props.emptyText}</p>}{subscribe}</>;
    }
    return (
      <>
        <ul className="ol-events">
          {items.map((e, n) => (
            <li key={n}>
              <p className="ol-events-date">
                <time dateTime={e.date}>{formatDate(e.date, ctx.language)}</time>
                {e.endDate && <> – <time dateTime={e.endDate}>{formatDate(e.endDate, ctx.language)}</time></>}
              </p>
              <h3>{e.href ? <a href={e.href}>{e.title}</a> : e.title}</h3>
              {(e.time || e.place) && <p className="ol-meta">{[e.time && formatTime(e.time, ctx.language), e.place].filter(Boolean).join(' · ')}</p>}
              {e.description && <p className="ol-events-text">{e.description}</p>}
              {e.signupHref && (e.endDate || e.date) >= ctx.today && (
                <p><a className="ol-events-signup" href={e.signupHref}>{e.full ? t('Complet : liste d’attente') : t('S’inscrire')}<span className="ol-sr-only"> : {e.title}</span></a></p>
              )}
              {props.calendar && (
                <a className="ol-events-add" href={`data:text/calendar;charset=utf-8,${encodeURIComponent(toIcs(e, `${blockId}-${e.date}-${n}`, ctx.today))}`} download={`${e.date}.ics`}>
                  {t('Ajouter au calendrier')}<span className="ol-sr-only"> : {e.title}</span>
                </a>
              )}
            </li>
          ))}
        </ul>
        {subscribe}
      </>
    );
  },
});
