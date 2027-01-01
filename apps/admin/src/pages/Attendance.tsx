import { useState, type FormEvent } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import type { AttendanceActivity, AttendancePerson, AttendanceSheet } from '@ologic/shared';
import { api, queryClient, useAction, useApi } from '../api';
import { Button, confirmAction, Empty, Loader, NumberField, PageHead, showError, Stale, TextField, toast } from '../ui';
import { ProNotice } from '../components/ProNotice';
import { locale, tr } from '../i18n';

/** Plusieurs portes à la fois : la liste suit les présences notées ailleurs. */
const REFRESH = 10_000;
const SHOWN = 50;

const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const day = (value: string) => new Date(`${value}T00:00:00Z`).toLocaleDateString(locale, { timeZone: 'UTC', year: 'numeric', month: 'long', day: 'numeric' });
const when = (a: AttendanceActivity) => [day(a.date), a.endTime ? `${a.time} – ${a.endTime}` : a.time, a.place].filter(Boolean).join(' · ');
const count = (a: AttendanceActivity) => tr('{n} présents, {total} inscrits', { n: a.present, total: a.registered });

export function Attendance() {
  const list = useApi<AttendanceActivity[]>('attendance', true, REFRESH);
  return (
    <div className="door">
      <PageHead title={tr('Présences')} />
      <ProNotice feature="activities-pro" />
      <Stale query={list} />
      <Loader query={list}>
        {() => list.data!.length ? (
          <ul className="list">
            {list.data!.map((a) => <li key={a._id}><span><Link to={`/presences/${a._id}`}>{a.title}</Link> <small>{when(a)} · {count(a)}</small></span></li>)}
          </ul>
        ) : <Empty>{tr('Aucune activité.')}</Empty>}
      </Loader>
    </div>
  );
}

const changed = () => Promise.all(['attendance', 'activities', 'registrations'].map((key) => queryClient.invalidateQueries({ queryKey: [key] })));

function PersonCard({ activity, person: p }: { activity: string; person: AttendancePerson }) {
  const path = `/api/attendance/${activity}/${p._id}`;
  const attend = useAction((change: { attended: number } | { add: number }) => api.put<AttendancePerson>(path, change), 'attendance');
  const remove = useAction(() => api.del(path), 'attendance', 'activities', 'registrations');
  const send = (change: { attended: number } | { add: number }) => attend.mutate(change, { onSuccess: (now) => { toast(now.attended ? tr('Présence notée') : tr('Présence annulée')); void changed(); }, onError: showError });
  return (
    <section className="card door-order" aria-label={p.name}>
      <h2>{p.name}</h2>
      {p.email && <p className="hint">{p.email}</p>}
      <p>
        <span className={p.attended >= p.persons ? 'tag tag-ok' : 'tag'}>{p.persons > 1 ? tr('Présents : {n} sur {total}', { n: p.attended, total: p.persons }) : p.attended ? tr('Présent') : tr('Absent')}</span>
        {p.status === 'waiting' && <span className="tag tag-warn">{tr('Liste d’attente')}</span>}
        {p.walkIn && <span className="tag">{tr('Sur place')}</span>}
      </p>
      <div className="door-actions">
        {p.attended < p.persons && <Button variant="primary" busy={attend.isPending} onClick={() => send({ attended: p.persons })}>{p.persons > 1 ? tr('Tous présents ({n})', { n: p.persons }) : tr('Marquer présent')}</Button>}
        {p.persons > 1 && p.attended < p.persons && <Button busy={attend.isPending} onClick={() => send({ add: 1 })}>{tr('Une personne')}</Button>}
        {p.attended > 0 && !p.walkIn && <Button variant="ghost" busy={attend.isPending} onClick={() => send({ add: -1 })}>{tr('Annuler une présence')}</Button>}
        {p.walkIn && <Button variant="ghost" busy={remove.isPending} onClick={async () => { if (await confirmAction({ title: tr('Retirer « {name} »?', { name: p.name }), text: tr('Cet ajout sur place sera effacé.'), action: tr('Retirer'), danger: true })) remove.mutate(undefined, { onError: showError }); }}>{tr('Retirer')}</Button>}
      </div>
    </section>
  );
}

function WalkIn({ activity }: { activity: string }) {
  const empty = { name: '', email: '', persons: 1 };
  const [who, setWho] = useState(empty);
  const add = useAction((body: typeof empty) => api.post(`/api/attendance/${activity}`, body), 'attendance', 'activities', 'registrations');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    add.mutate(who, { onSuccess: () => { setWho(empty); toast(tr('Présence notée')); }, onError: showError });
  };
  return (
    <details className="card door-order">
      <summary>{tr('Ajouter une personne sans inscription')}</summary>
      <form onSubmit={submit}>
        <TextField label={tr('Nom')} value={who.name} onChange={(name) => setWho({ ...who, name })} />
        <TextField label={tr('Courriel (facultatif)')} type="email" value={who.email} onChange={(email) => setWho({ ...who, email })} />
        <NumberField label={tr('Personnes')} min={1} max={50} value={who.persons} onChange={(persons) => setWho({ ...who, persons })} />
        <div className="door-actions"><Button type="submit" variant="primary" busy={add.isPending} disabled={!who.name.trim()}>{tr('Ajouter comme présent')}</Button></div>
      </form>
    </details>
  );
}

/** La feuille d'une activité; `?inscription=`, lu du code QR, met la personne en tête. */
export function AttendanceDetail() {
  const { id } = useParams();
  const sheet = useApi<AttendanceSheet>(`attendance/${id}`, true, REFRESH);
  const [params, setParams] = useSearchParams();
  const scanned = params.get('inscription');
  const [search, setSearch] = useState('');
  return (
    <div className="door">
      <PageHead title={sheet.data?.activity.title ?? tr('Présences')}><Link className="btn" to="/presences">{tr('Toutes les activités')}</Link></PageHead>
      <ProNotice feature="activities-pro" />
      <Stale query={sheet} />
      <Loader query={sheet}>
        {() => {
          const { activity, people, started } = sheet.data!;
          const words = plain(search.trim());
          const one = scanned ? people.find((p) => p._id === scanned) : undefined;
          // Les personnes attendues d'abord.
          const found = people
            .filter((p) => !words || plain(`${p.name} ${p.email}`).includes(words))
            .sort((a, b) => Number(a.attended >= a.persons) - Number(b.attended >= b.persons));
          return (
            <>
              <p className="hint">{when(activity)}</p>
              <p className="door-count" role="status">{count(activity)}</p>
              {scanned ? (
                <>
                  {one ? <PersonCard activity={activity._id} person={one} /> : <p className="door-alert" role="alert">{tr('Ce code ne correspond à aucune inscription de cette activité.')}</p>}
                  <div className="door-actions"><Button onClick={() => setParams({})}>{tr('Voir toute la liste')}</Button></div>
                </>
              ) : (
                <>
                  {started && <WalkIn activity={activity._id} />}
                  <TextField label={tr('Rechercher : nom ou courriel')} type="search" value={search} onChange={setSearch} />
                  {found.slice(0, SHOWN).map((p) => <PersonCard key={p._id} activity={activity._id} person={p} />)}
                  {found.length > SHOWN && <p className="hint">{tr('{n} autres personnes : précisez la recherche.', { n: found.length - SHOWN })}</p>}
                  {!found.length && <Empty>{tr('Aucune inscription trouvée.')}</Empty>}
                </>
              )}
            </>
          );
        }}
      </Loader>
    </div>
  );
}
