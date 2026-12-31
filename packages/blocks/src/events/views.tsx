// Présentations de l'Agenda : liste, liste par mois, liste compacte et cartes.
import type { RenderContext } from '../types';
import { columnsStyle } from '../util';
import type { Item } from './list';
import { AddToCalendar, Dates, monthName, SignupLink, timeAndPlace, Title } from './parts';

export interface ViewProps { items: Item[]; ctx: RenderContext; blockId: string; calendar: boolean }

const uid = (blockId: string, e: Item, n: number) => `${blockId}-${e.date}-${n}`;

function Body({ e, n, ctx, blockId, calendar, heading: Heading }: Omit<ViewProps, 'items'> & { e: Item; n: number; heading: 'h3' | 'h4' }) {
  const meta = timeAndPlace(e, ctx.language);
  return (
    <>
      <p className="ol-events-date"><Dates e={e} language={ctx.language} /></p>
      <Heading><Title e={e} /></Heading>
      {meta && <p className="ol-meta">{meta}</p>}
      {e.categoryLabel && <p className="ol-events-category">{e.categoryLabel}</p>}
      {e.description && <p className="ol-events-text">{e.description}</p>}
      {e.signupHref && (e.endDate || e.date) >= ctx.today && <p><SignupLink e={e} ctx={ctx} /></p>}
      {calendar && <AddToCalendar e={e} ctx={ctx} uid={uid(blockId, e, n)} />}
    </>
  );
}

export function ListView({ items, ...rest }: ViewProps) {
  return <ul className="ol-events">{items.map((e, n) => <li key={n}><Body e={e} n={n} heading="h3" {...rest} /></li>)}</ul>;
}

export function MonthsView({ items, ...rest }: ViewProps) {
  const months: [string, [Item, number][]][] = [];
  items.forEach((e, n) => {
    const month = e.date.slice(0, 7);
    if (months.at(-1)?.[0] !== month) months.push([month, []]);
    months.at(-1)![1].push([e, n]);
  });
  return (
    <>
      {months.map(([month, list]) => (
        <section className="ol-events-month" key={`${month}-${list[0][1]}`}>
          <h3>{monthName(month, rest.ctx.language)}</h3>
          <ul className="ol-events">{list.map(([e, n]) => <li key={n}><Body e={e} n={n} heading="h4" {...rest} /></li>)}</ul>
        </section>
      ))}
    </>
  );
}

/** Jour et mois abrégé, en évidence à côté du titre. */
export function DateBadge({ date, language }: { date: string; language: string }) {
  const at = new Date(`${date}T00:00:00Z`);
  return (
    <time className="ol-date-badge" dateTime={date}>
      <strong>{at.getUTCDate()}</strong> <span>{at.toLocaleDateString(language, { month: 'short', timeZone: 'UTC' })}</span>
    </time>
  );
}

export function CompactView({ items, ctx, blockId, calendar }: ViewProps) {
  return (
    <ul className="ol-events-compact">
      {items.map((e, n) => (
        <li key={n}>
          <DateBadge date={e.date} language={ctx.language} />
          <div>
            <h3><Title e={e} /></h3>
            <p className="ol-meta">
              {e.endDate && <><Dates e={e} language={ctx.language} /> · </>}
              {timeAndPlace(e, ctx.language)}
            </p>
          </div>
          <div className="ol-events-actions">
            <SignupLink e={e} ctx={ctx} />
            {calendar && <AddToCalendar e={e} ctx={ctx} uid={uid(blockId, e, n)} />}
          </div>
        </li>
      ))}
    </ul>
  );
}

export function CardsView({ items, columns, ...rest }: ViewProps & { columns: number }) {
  return (
    <ul className="ol-cards ol-cards-filled ol-events-cards" style={columnsStyle(columns)}>
      {items.map((e, n) => <li className="ol-card" key={n}><div className="ol-card-body"><Body e={e} n={n} heading="h3" {...rest} /></div></li>)}
    </ul>
  );
}
