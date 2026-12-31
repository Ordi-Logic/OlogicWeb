// Calendrier mensuel. Le script du site montre un mois à la fois; sans lui, tous se suivent.
import { createT } from '@ologic/shared';
import type { RenderContext } from '../types';
import { formatTime } from '../util';
import type { Item } from './list';
import { monthName, Title } from './parts';

/** Mois au plus à partir du mois courant, lui compris; et autant de mois passés, sur demande. */
const MONTHS = 12;

const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const at = (date: string) => Date.parse(`${date}T00:00:00Z`);
/** `AAAA-MM` décalé de `n` mois. */
const shift = (month: string, n: number) => iso(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1 + n, 1)).slice(0, 7);
const earlier = (a: string, b: string) => (a < b ? a : b);
const later = (a: string, b: string) => (a > b ? a : b);

/** Mois à montrer, dans l'ordre : du premier (le courant, ou un passé sur demande) au dernier qui a un événement. */
export function calendarMonths(items: Item[], today: string, showPast: boolean): string[] {
  const current = today.slice(0, 7);
  const from = !showPast ? current : later(shift(current, -MONTHS), items.reduce((m, e) => earlier(m, e.date.slice(0, 7)), current));
  const to = earlier(shift(current, MONTHS - 1), items.reduce((m, e) => later(m, (e.endDate || e.date).slice(0, 7)), current));
  const months = [];
  for (let month = from; month <= to; month = shift(month, 1)) months.push(month);
  return months;
}

/** Semaines d'un mois, du dimanche au samedi; chaîne vide hors du mois. */
function weeks(month: string): string[][] {
  const first = at(`${month}-01`);
  const days = Math.round((at(`${shift(month, 1)}-01`) - first) / 86_400_000);
  const cells: string[] = Array(new Date(first).getUTCDay()).fill('');
  for (let n = 0; n < days; n++) cells.push(iso(first + n * 86_400_000));
  while (cells.length % 7) cells.push('');
  return Array.from({ length: cells.length / 7 }, (_, w) => cells.slice(w * 7, w * 7 + 7));
}

export function CalendarView({ items, ctx, showPast }: { items: Item[]; ctx: RenderContext; showPast: boolean }) {
  const t = createT(ctx.lang);
  const current = ctx.today.slice(0, 7);
  const months = calendarMonths(items, ctx.today, showPast);
  const format = (date: string, options: Intl.DateTimeFormatOptions) => new Date(at(date)).toLocaleDateString(ctx.language, { ...options, timeZone: 'UTC' });
  // Le 4 janvier 1970 était un dimanche.
  const weekdays = Array.from({ length: 7 }, (_, n) => iso(at('1970-01-04') + n * 86_400_000));
  const on = (date: string) => items.filter((e) => e.date <= date && (e.endDate || e.date) >= date).sort((a, b) => a.time.localeCompare(b.time));
  return (
    <div className={`ol-cal${ctx.mode === 'edit' ? ' ol-cal-preview' : ''}`}>
      {months.length > 1 && (
        <p className="ol-cal-controls">
          <button type="button" data-step="-1"><span aria-hidden="true">‹</span><span className="ol-sr-only">{t('Mois précédent')}</span></button>
          <button type="button" data-step="1"><span aria-hidden="true">›</span><span className="ol-sr-only">{t('Mois suivant')}</span></button>
        </p>
      )}
      <div className="ol-cal-months" aria-live="polite">
        {months.map((month) => (
          <table className={`ol-cal-month${month === current ? ' is-current' : ''}`} key={month}>
            <caption>{monthName(month, ctx.language)}</caption>
            <thead>
              <tr>{weekdays.map((d) => <th key={d} scope="col" abbr={format(d, { weekday: 'long' })}>{format(d, { weekday: 'short' })}</th>)}</tr>
            </thead>
            <tbody>
              {weeks(month).map((week, w) => (
                <tr key={w}>
                  {week.map((date, d) => {
                    if (!date) return <td key={d} className="ol-cal-out" />;
                    const list = on(date);
                    return (
                      <td key={d} className={list.length ? 'ol-cal-busy' : undefined} aria-current={date === ctx.today ? 'date' : undefined}>
                        <time dateTime={date}>
                          <span className="ol-cal-day" aria-hidden="true">{Number(date.slice(8))}</span>
                          <span className="ol-cal-long">{format(date, { weekday: 'long', day: 'numeric', month: 'long' })}</span>
                        </time>
                        {list.length > 0 && (
                          <ul>
                            {list.map((e, n) => (
                              <li key={n}>{e.time && <span className="ol-cal-time">{formatTime(e.time, ctx.language)} </span>}<Title e={e} /></li>
                            ))}
                          </ul>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
              {/* En bloc étroit, seuls les jours occupés restent : un mois vide le dit. */}
              {!weeks(month).flat().some((date) => date && on(date).length) && <tr className="ol-cal-none"><td colSpan={7}>{t('Rien ce mois-ci.')}</td></tr>}
            </tbody>
          </table>
        ))}
      </div>
    </div>
  );
}
