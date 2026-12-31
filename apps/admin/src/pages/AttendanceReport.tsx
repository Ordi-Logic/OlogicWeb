import { Download } from 'lucide-react';
import { useState } from 'react';
import { dayIn, type AttendanceCounts, type AttendanceReport as Report, type Settings } from '@ologic/shared';
import { useApi } from '../api';
import { Button, download, Empty, Loader, PageHead, TextField } from '../ui';
import { ProNotice } from '../components/ProNotice';
import { tr } from '../i18n';

const rate = (c: AttendanceCounts) => (c.registered ? `${Math.round((100 * c.present) / c.registered)} %` : '—');
const numbers = (c: AttendanceCounts) => <><td>{c.registered}</td><td>{c.present}</td><td>{c.absent}</td><td>{c.walkIns}</td><td>{rate(c)}</td></>;

function People({ query }: { query: string }) {
  const report = useApi<Report>(`attendance-report?${query}`);
  return (
    <Loader query={report}>
      {() => (
        <div className="scroll"><table>
          <thead><tr><th>{tr('Nom')}</th><th>{tr('Courriel')}</th><th>{tr('Personnes')}</th><th>{tr('Présents')}</th><th>{tr('Sur place')}</th></tr></thead>
          <tbody>{report.data!.people?.map((p) => <tr key={p._id}><td>{p.name}</td><td>{p.email || '—'}</td><td>{p.persons}</td><td>{p.attended}</td><td>{p.walkIn ? tr('Oui') : '—'}</td></tr>)}</tbody>
        </table></div>
      )}
    </Loader>
  );
}

function View({ today }: { today: string }) {
  const [from, setFrom] = useState(`${today.slice(0, 4)}-01-01`);
  const [to, setTo] = useState(today);
  const [activity, setActivity] = useState('');
  const query = new URLSearchParams({ from, to, activity }).toString();
  const report = useApi<Report>(`attendance-report?${new URLSearchParams({ from, to }).toString()}`);
  const chosen = report.data?.rows.find((r) => r._id === activity);
  return (
    <>
      <PageHead title={tr('Rapports de présence')} intro={tr('Activités commencées dans la période. Les personnes en liste d’attente qui ne sont pas venues ne comptent pas.')}>
        <Button icon={<Download size={15} />} onClick={() => download(`/api/attendance-report.pdf?${query}`)}>{tr('Exporter (PDF)')}</Button>
        <Button icon={<Download size={15} />} onClick={() => download(`/api/attendance-report.csv?${query}`)}>{tr('Exporter (CSV)')}</Button>
      </PageHead>
      <ProNotice feature="activities-pro" />
      <div className="report-filters">
        <TextField label={tr('Du')} type="date" value={from} max={to} onChange={(v) => { setFrom(v); setActivity(''); }} />
        <TextField label={tr('Au')} type="date" value={to} min={from} max={today} onChange={(v) => { setTo(v); setActivity(''); }} />
      </div>
      <Loader query={report}>
        {() => !report.data!.rows.length ? <Empty>{tr('Aucune activité sur cette période.')}</Empty> : (
          <div className="scroll"><table>
            <thead><tr><th>{tr('Date')}</th><th>{tr('Activité')}</th><th>{tr('Inscrits')}</th><th>{tr('Présents')}</th><th>{tr('Absents')}</th><th>{tr('Sur place')}</th><th>{tr('Taux')}</th></tr></thead>
            <tbody>
              {report.data!.rows.map((r) => (
                <tr key={r._id}>
                  <td>{r.date}</td>
                  <td><button type="button" className="btn btn-ghost" aria-expanded={r._id === activity} onClick={() => setActivity(r._id === activity ? '' : r._id)}>{r.title}</button></td>
                  {numbers(r)}
                </tr>
              ))}
              <tr><th /><th>{tr('Total')}</th>{numbers(report.data!.totals)}</tr>
            </tbody>
          </table></div>
        )}
      </Loader>
      {chosen && (
        <>
          <h2>{tr('Liste : {name}', { name: chosen.title })}</h2>
          <p className="hint">{tr('Les exports contiennent aussi cette liste, et seulement cette activité.')}</p>
          <People query={query} />
        </>
      )}
    </>
  );
}

export function AttendanceReport() {
  const settings = useApi<Settings>('settings');
  return <Loader query={settings}>{() => <View today={dayIn(settings.data!.timeZone)} />}</Loader>;
}
