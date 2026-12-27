import { useState } from 'react';
import type { StatsReport } from '@ologic/shared';
import { useApi } from '../api';
import { Empty, Loader, PageHead, SelectField } from '../ui';
import { locale, tr } from '../i18n';

const num = (n: number) => n.toLocaleString(locale);
/** Midi : la date ne change pas avec le fuseau du navigateur. */
const label = (day: string, month: boolean) => new Date(`${day}T12:00:00`).toLocaleDateString(locale, month ? { month: 'long', year: 'numeric' } : { day: 'numeric', month: 'short' });

/** Sur un an, les jours sont regroupés par mois. */
function periods(days: StatsReport['days'], byMonth: boolean) {
  if (!byMonth) return days.map((d) => ({ ...d, name: label(d.day, false) }));
  const months = new Map<string, StatsReport['days'][number] & { name: string }>();
  for (const d of days) {
    const key = d.day.slice(0, 7);
    const m = months.get(key) ?? { day: key, views: 0, visits: 0, name: label(d.day, true) };
    months.set(key, { ...m, views: m.views + d.views, visits: m.visits + d.visits });
  }
  return [...months.values()];
}

function Chart({ data, unit }: { data: ReturnType<typeof periods>; unit: string }) {
  const [active, setActive] = useState<number | null>(null);
  const max = Math.max(1, ...data.map((d) => d.views));
  const shown = active === null ? null : data[active];
  return (
    <section className="card">
      <h2>{unit}</h2>
      <p className="chart-readout" aria-live="polite">{shown ? tr('{date} : {views} pages vues, {visits} visites', { date: shown.name, views: num(shown.views), visits: num(shown.visits) }) : tr('Maximum : {n}', { n: num(max) })}</p>
      <div className="chart" onMouseLeave={() => setActive(null)}>
        {data.map((d, i) => (
          <button key={d.day} type="button" aria-label={tr('{date} : {views} pages vues, {visits} visites', { date: d.name, views: num(d.views), visits: num(d.visits) })} onMouseEnter={() => setActive(i)} onFocus={() => setActive(i)} onBlur={() => setActive(null)}>
            {d.views > 0 && <span style={{ height: `${(d.views / max) * 100}%` }} />}
          </button>
        ))}
      </div>
      <div className="chart-axis"><span>{data[0].name}</span><span>{data[data.length - 1].name}</span></div>
      <details>
        <summary>{tr('Voir les chiffres')}</summary>
        <table>
          <thead><tr><th>{tr('Date')}</th><th>{tr('Pages vues')}</th><th>{tr('Visites')}</th></tr></thead>
          <tbody>{[...data].reverse().map((d) => <tr key={d.day}><td>{d.name}</td><td>{num(d.views)}</td><td>{num(d.visits)}</td></tr>)}</tbody>
        </table>
      </details>
    </section>
  );
}

function Top({ title, column, rows, empty }: { title: string; column: string; rows: StatsReport['pages']; empty: string }) {
  return (
    <section>
      <h2>{title}</h2>
      {!rows.length ? <Empty>{empty}</Empty> : (
        <table>
          <thead><tr><th>{column}</th><th>{tr('Pages vues')}</th></tr></thead>
          <tbody>{rows.map((r) => <tr key={r.key}><td><code>{r.key}</code></td><td>{num(r.views)}</td></tr>)}</tbody>
        </table>
      )}
    </section>
  );
}

export function Stats() {
  const [days, setDays] = useState('30');
  const report = useApi<StatsReport>(`stats?days=${days}`);
  return (
    <>
      <PageHead title={tr('Statistiques')} intro={tr('Sans témoins ni adresses IP. Les robots et les personnes connectées ne sont pas comptés.')}>
        <SelectField label={tr('Période')} value={days} onChange={setDays} options={[{ value: '7', label: tr('7 jours') }, { value: '30', label: tr('30 jours') }, { value: '365', label: tr('12 mois') }]} />
      </PageHead>
      <Loader query={report}>
        {() => {
          const { enabled, days: list, pages, sources } = report.data!;
          const total = (key: 'views' | 'visits') => num(list.reduce((n, d) => n + d[key], 0));
          return (
            <>
              {!enabled && <p role="alert">{tr('La mesure de la fréquentation est désactivée dans les réglages.')}</p>}
              <dl className="tiles">
                <div className="card"><dt>{tr('Pages vues')}</dt><dd>{total('views')}</dd></div>
                <div className="card"><dt>{tr('Visites')}</dt><dd>{total('visits')}</dd></div>
              </dl>
              <Chart key={days} data={periods(list, days === '365')} unit={days === '365' ? tr('Pages vues par mois') : tr('Pages vues par jour')} />
              <Top title={tr('Pages les plus vues')} column={tr('Adresse')} rows={pages} empty={tr('Aucune page vue sur cette période.')} />
              <Top title={tr('Provenance des visites')} column={tr('Site')} rows={sources} empty={tr('Aucun site de provenance sur cette période.')} />
            </>
          );
        }}
      </Loader>
    </>
  );
}
