// Tri et filtres des événements, partagés par les blocs Agenda et Activité.
import { zHref } from '@ologic/shared';
import { z } from 'zod';
import type { ActivitySummary, RenderContext } from '../types';
import { day, localHref } from '../util';

export const zItem = z.object({
  title: z.string().max(200).default(''),
  date: z.string().max(40).default(''),
  endDate: z.string().max(40).default(''),
  time: z.string().max(10).default(''),
  endTime: z.string().max(10).default(''),
  place: z.string().max(200).default(''),
  description: z.string().max(1000).default(''),
  href: zHref.default(''),
});
export type Event = z.output<typeof zItem>;
export const empty: Event = { title: '', date: '', endDate: '', time: '', endTime: '', place: '', description: '', href: '' };

export type Shown = Partial<Event> & { signupHref?: string; full?: boolean; categoryLabel?: string };
export type Item = Shown & Event;

/**
 * Événements à montrer, complets seulement : ceux à venir ou en cours, du plus proche au plus lointain, puis, sur
 * demande, les passés du plus récent au plus ancien.
 */
export function listed<R extends Partial<Event>>(items: R[], today: string, showPast: boolean): (R & Event)[] {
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

export const PERIODS = ['all', '7', '30', '90', 'month'] as const;
export type Period = (typeof PERIODS)[number];

/** Garde les événements qui touchent la période : les prochains jours, ou tout le mois en cours. */
export function inPeriod<R extends Event>(items: R[], today: string, period: Period): R[] {
  if (period === 'all') return items;
  const month = today.slice(0, 7);
  const [from, to] = period === 'month'
    ? [`${month}-01`, `${month}-31`]
    : [today, new Date(Date.parse(`${today}T00:00:00Z`) + Number(period) * 86_400_000).toISOString().slice(0, 10)];
  return items.filter((e) => e.date <= to && (e.endDate || e.date) >= from);
}

export const filterShape = {
  signupFilter: z.enum(['all', 'open', 'available']).default('all'),
  access: z.enum(['all', 'public', 'members']).default('all'),
  category: z.string().max(80).default(''),
};
export const filterDefaults = { signupFilter: 'all' as const, access: 'all' as const, category: '' };
export type Filters = { [K in keyof typeof filterDefaults]: z.output<(typeof filterShape)[K]> };

export const filterActivities = (list: ActivitySummary[], { signupFilter, access, category }: Filters) =>
  list.filter((a) =>
    (signupFilter === 'all' || (a.signup && (signupFilter === 'open' || !a.full)))
    && (access === 'all' || a.access === access)
    && (!category || a.category === category));

export const activityHref = (ctx: Pick<RenderContext, 'base'>, id: string) => localHref(ctx, `/activite/${id}`);

/** Activité sous la forme d'un événement, avec les liens vers sa page. */
export function activityEvent(ctx: RenderContext, a: ActivitySummary) {
  const href = activityHref(ctx, a._id);
  const { title, date, endDate, time, endTime = '', place, description, full, categoryLabel } = a;
  return { title, date, endDate, time, endTime, place, description, full, categoryLabel, href, signupHref: a.signup ? href : undefined };
}
