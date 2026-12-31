import { createT, msg } from '@ologic/shared';
import { z } from 'zod';
import { defineBlock, type BlockField } from '../types';
import { Placeholder } from '../util';
import { CalendarView } from './calendar';
import { activityEvent, empty, filterActivities, filterDefaults, filterShape, inPeriod, listed, PERIODS, zItem, type Event, type Period, type Shown } from './list';
import { CardsView, CompactView, ListView, MonthsView } from './views';

/** Filtres des activités, affichés quand `when` est vrai. */
export const filterFields = (when: BlockField['when']): BlockField[] => [
  { when, key: 'signupFilter', label: 'Inscriptions', kind: 'select', options: [{ value: 'all', label: 'Toutes les activités' }, { value: 'open', label: 'Inscriptions ouvertes' }, { value: 'available', label: 'Inscriptions ouvertes, avec des places' }] },
  { when, key: 'access', label: 'Qui peut s’inscrire', kind: 'select', options: [{ value: 'all', label: 'Peu importe' }, { value: 'public', label: 'Tout le monde' }, { value: 'members', label: 'Les membres seulement' }] },
  { when, key: 'category', label: 'Catégorie', help: 'La catégorie se saisit dans chaque activité.', kind: 'activityCategory' },
];

type Listing = { view: string; showPast: boolean; period: Period };

/** Le calendrier montre aussi les jours déjà passés du mois, et tous les mois à venir. */
function kept<R extends Partial<Event>>(items: R[], today: string, { view, showPast, period }: Listing) {
  if (view === 'calendar') return listed(items, today, true).filter((e) => showPast || (e.endDate || e.date) >= `${today.slice(0, 7)}-01`);
  return inPeriod(listed(items, today, showPast), today, period);
}

export const events = defineBlock({
  type: 'events',
  label: 'Agenda',
  icon: 'CalendarDays',
  description: 'Événements triés par date, en liste, en cartes ou en calendrier',
  schema: z.object({
    source: z.enum(['manual', 'activities']).default('manual'),
    items: z.array(zItem).max(200).default([]),
    view: z.enum(['list', 'months', 'compact', 'cards', 'calendar']).default('list'),
    columns: z.number().int().min(2).max(4).default(3),
    ...filterShape,
    period: z.enum(PERIODS).default('all'),
    limit: z.number().int().min(1).max(100).default(10),
    showPast: z.boolean().default(false),
    calendar: z.boolean().default(true),
    emptyText: z.string().max(500).default('Aucun événement à venir.'),
  }),
  defaults: { source: 'manual', items: [], view: 'list', columns: 3, ...filterDefaults, period: 'all', limit: 10, showPast: false, calendar: true, emptyText: 'Aucun événement à venir.' },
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
    { key: 'view', label: 'Présentation', kind: 'select', options: [{ value: 'list', label: 'Liste' }, { value: 'months', label: 'Liste par mois' }, { value: 'compact', label: 'Liste compacte' }, { value: 'cards', label: 'Cartes' }, { value: 'calendar', label: 'Calendrier mensuel' }] },
    { when: { key: 'view', is: 'cards' }, key: 'columns', label: 'Colonnes', kind: 'number', min: 2, max: 4 },
    ...filterFields({ key: 'source', is: 'activities' }),
    { key: 'period', label: 'Période', help: 'Sans effet sur le calendrier.', kind: 'select', options: [{ value: 'all', label: 'Tout ce qui vient' }, { value: '7', label: 'Les 7 prochains jours' }, { value: '30', label: 'Les 30 prochains jours' }, { value: '90', label: 'Les 90 prochains jours' }, { value: 'month', label: 'Le mois en cours' }] },
    { key: 'limit', label: "Nombre d'événements affichés", help: 'Sans effet sur le calendrier.', kind: 'number', min: 1, max: 100 },
    { key: 'showPast', label: 'Montrer les événements passés', kind: 'toggle' },
    { key: 'calendar', label: 'Proposer « Ajouter au calendrier »', kind: 'toggle' },
    { key: 'emptyText', label: 'Message si vide', kind: 'text' },
  ],
  atDate: (props, today) => ({ ...props, items: kept(props.items, today, props) }),
  selectRows: (props, rows, today) => kept(rows, today, props),
  render: ({ props, ctx, blockId, rows }) => {
    const activities = props.source === 'activities';
    const all = ctx.activities ?? [];
    const source: Shown[] = activities ? filterActivities(all, props).map((a) => activityEvent(ctx, a)) : (rows ?? props.items);
    const found = kept(source, ctx.today, props);
    const items = props.view === 'calendar' ? found : found.slice(0, props.limit);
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
    if (ctx.mode === 'edit' && !(activities ? all.length : source.length))
      return <Placeholder ctx={ctx} text={activities ? msg('Aucune activité : créez-en une dans « Activités »') : rows ? msg('Aucun événement à venir : vérifiez la source et les champs Titre et Date') : msg('Ajoutez un événement dans le panneau Contenu')} />;
    // Un calendrier vide reste un calendrier.
    if (!items.length && props.view !== 'calendar') return <>{props.emptyText && <p>{props.emptyText}</p>}{subscribe}</>;
    const shared = { items, ctx, blockId, calendar: props.calendar };
    return (
      <>
        {props.view === 'calendar' ? <CalendarView items={items} ctx={ctx} showPast={props.showPast} />
          : props.view === 'months' ? <MonthsView {...shared} />
          : props.view === 'compact' ? <CompactView {...shared} />
          : props.view === 'cards' ? <CardsView {...shared} columns={props.columns} />
          : <ListView {...shared} />}
        {subscribe}
      </>
    );
  },
});
