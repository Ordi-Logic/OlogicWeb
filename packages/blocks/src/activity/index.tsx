import { createT, msg } from '@ologic/shared';
import { z } from 'zod';
import { filterFields } from '../events';
import { activityEvent, filterActivities, filterDefaults, filterShape, listed } from '../events/list';
import { AddToCalendar, Dates, SignupLink, timeAndPlace, Title } from '../events/parts';
import { DateBadge } from '../events/views';
import { defineBlock } from '../types';
import { formatDate, Placeholder } from '../util';
import { SignupForm } from './form';

export const activity = defineBlock({
  type: 'activity',
  label: 'Activité',
  icon: 'CalendarCheck',
  description: 'Une seule activité, choisie ou la prochaine, avec son inscription',
  schema: z.object({
    choice: z.enum(['next', 'chosen']).default('next'),
    activityId: z.string().max(64).default(''),
    ...filterShape,
    format: z.enum(['card', 'banner', 'compact', 'form']).default('card'),
    showDescription: z.boolean().default(true),
    calendar: z.boolean().default(true),
    emptyText: z.string().max(500).default('Aucune activité à venir.'),
  }),
  defaults: { choice: 'next', activityId: '', ...filterDefaults, format: 'card', showDescription: true, calendar: true, emptyText: 'Aucune activité à venir.' },
  defaultSpan: 6,
  fields: [
    { key: 'choice', label: 'Activité affichée', kind: 'select', options: [{ value: 'next', label: 'La prochaine activité' }, { value: 'chosen', label: 'Une activité choisie' }] },
    { when: { key: 'choice', is: 'chosen' }, key: 'activityId', label: 'Activité', kind: 'activity' },
    ...filterFields({ key: 'choice', is: 'next' }),
    { key: 'format', label: 'Format', kind: 'select', options: [{ value: 'card', label: 'Carte complète' }, { value: 'banner', label: 'Bannière' }, { value: 'compact', label: 'Compacte' }, { value: 'form', label: 'Avec le formulaire d’inscription' }] },
    { key: 'showDescription', label: 'Afficher la description', help: 'Sans effet sur le format compact.', kind: 'toggle' },
    { key: 'calendar', label: 'Proposer « Ajouter au calendrier »', kind: 'toggle' },
    { key: 'emptyText', label: 'Message si vide', kind: 'text' },
  ],
  render: ({ props, ctx, blockId }) => {
    const t = createT(ctx.lang);
    const all = ctx.activities ?? [];
    // Une activité passée reste affichée quand elle est choisie.
    const found = props.choice === 'chosen'
      ? all.find((a) => a._id === props.activityId)
      : listed(filterActivities(all, props), ctx.today, false)[0];
    if (!found) {
      if (ctx.mode === 'edit' && !all.length) return <Placeholder ctx={ctx} text={msg('Aucune activité : créez-en une dans « Activités »')} />;
      if (ctx.mode === 'edit' && props.choice === 'chosen') return <Placeholder ctx={ctx} text={msg('Choisissez une activité dans le panneau Contenu')} />;
      return props.emptyText ? <p>{props.emptyText}</p> : null;
    }
    const e = activityEvent(ctx, found);
    const over = (found.endDate || found.date) < ctx.today;
    const meta = timeAndPlace(e, ctx.language);
    const category = found.categoryLabel && <p className="ol-events-category">{found.categoryLabel}</p>;
    const description = props.showDescription && found.description && <p className="ol-events-text">{found.description}</p>;
    const add = props.calendar && !over && <AddToCalendar e={e} ctx={ctx} uid={`${blockId}-${e.date}`} />;
    const ended = over && <p className="ol-activity-ended">{t('Activité terminée')}</p>;

    if (props.format === 'compact')
      return (
        <div className="ol-activity ol-activity-compact">
          <h3><Title e={e} /></h3>
          <p className="ol-meta"><Dates e={e} language={ctx.language} />{meta && ` · ${meta}`}</p>
          {ended || <SignupLink e={e} ctx={ctx} />}
          {add}
        </div>
      );

    if (props.format === 'banner')
      return (
        <div className="ol-activity ol-activity-banner">
          <DateBadge date={e.date} language={ctx.language} />
          <div className="ol-activity-body">
            {category}
            <h3><Title e={e} /></h3>
            {(e.endDate || meta) && <p className="ol-meta">{e.endDate && <><Dates e={e} language={ctx.language} />{meta && ' · '}</>}{meta}</p>}
            {description}
          </div>
          <div className="ol-activity-actions">
            {ended || <SignupLink e={e} ctx={ctx} button />}
            {add}
          </div>
        </div>
      );

    return (
      <div className={`ol-activity ol-activity-${props.format}`} id={`activite-${found._id}`}>
        {category}
        <h3><Title e={e} /></h3>
        <p className="ol-events-date"><Dates e={e} language={ctx.language} /></p>
        {meta && <p className="ol-meta">{meta}</p>}
        {description}
        {!over && found.places !== null && <p>{found.full ? t('Complet') : t('Places disponibles : {n}', { n: found.places })}</p>}
        {!over && found.signup && found.deadline && <p>{t('Inscription jusqu’au {date}', { date: formatDate(found.deadline, ctx.language) })}</p>}
        {ended || (props.format === 'form'
          ? <SignupForm activity={found} ctx={ctx} blockId={blockId} />
          : found.signup && <p><SignupLink e={e} ctx={ctx} button /></p>)}
        {add}
      </div>
    );
  },
});
