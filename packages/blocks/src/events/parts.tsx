// Morceaux communs aux présentations d'événements.
import { createT } from '@ologic/shared';
import type { RenderContext } from '../types';
import { formatDate, formatTimes } from '../util';
import { toIcs } from './ics';
import type { Event, Item } from './list';

export function Dates({ e, language }: { e: Event; language: string }) {
  return (
    <>
      <time dateTime={e.date}>{formatDate(e.date, language)}</time>
      {e.endDate && <> – <time dateTime={e.endDate}>{formatDate(e.endDate, language)}</time></>}
    </>
  );
}

export const timeAndPlace = (e: Event, language: string) => [formatTimes(e.time, e.endTime, language), e.place].filter(Boolean).join(' · ');

export const monthName = (date: string, language: string) =>
  new Date(`${date.slice(0, 7)}-01T00:00:00Z`).toLocaleDateString(language, { month: 'long', year: 'numeric', timeZone: 'UTC' });

/** Seulement tant que l'événement n'est pas passé. */
export function SignupLink({ e, ctx, button }: { e: Item; ctx: RenderContext; button?: boolean }) {
  const t = createT(ctx.lang);
  if (!e.signupHref || (e.endDate || e.date) < ctx.today) return null;
  return (
    <a className={button ? 'ol-button ol-button-solid' : 'ol-events-signup'} href={e.signupHref}>
      {e.full ? t('Complet : liste d’attente') : t('S’inscrire')}<span className="ol-sr-only"> : {e.title}</span>
    </a>
  );
}

export function AddToCalendar({ e, uid, ctx }: { e: Event; uid: string; ctx: Pick<RenderContext, 'lang' | 'today'> }) {
  const t = createT(ctx.lang);
  return (
    <a className="ol-events-add" href={`data:text/calendar;charset=utf-8,${encodeURIComponent(toIcs(e, uid, ctx.today))}`} download={`${e.date}.ics`}>
      {t('Ajouter au calendrier')}<span className="ol-sr-only"> : {e.title}</span>
    </a>
  );
}

export const Title = ({ e }: { e: Event }) => (e.href ? <a href={e.href}>{e.title}</a> : <>{e.title}</>);
