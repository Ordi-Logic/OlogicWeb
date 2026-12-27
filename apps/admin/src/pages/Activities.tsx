import { Download, Plus, Trash2, Users } from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router';
import { LANG_NAMES, type Activity, type Lang, type Registration, type RegistrationStatus } from '@ologic/shared';
import { api, useAction, useApi, useCan } from '../api';
import { Button, confirmAction, download, Empty, fmtDate, Loader, NumberField, PageHead, SelectField, showError, TextArea, TextField, toast, Toggle } from '../ui';
import { useSecondLang } from '../components/Translations';
import { locale, tr } from '../i18n';
import { saveFailed, useDraft, useUnsaved } from '../components/Unsaved';

type Counts = Record<string, Record<RegistrationStatus, number>>;
const day = (value: string) => new Date(`${value}T00:00:00Z`).toLocaleDateString(locale, { timeZone: 'UTC', year: 'numeric', month: 'long', day: 'numeric' });
const today = () => new Date().toLocaleDateString('sv');

export function Activities() {
  const list = useApi<Activity[]>('activities');
  const counts = useApi<Counts>('registrations/counts');
  const canEdit = useCan('ecriture');
  const navigate = useNavigate();
  const create = useAction(() => api.post<Activity>('/api/activities', { title: tr('Nouvelle activité'), date: today() }), 'activities');
  const remove = useAction((id: string) => api.del(`/api/activities/${id}`), 'activities', 'registrations');
  const summary = (a: Activity) => {
    const c = counts.data?.[a._id];
    const taken = c?.confirmed ?? 0;
    return `${day(a.date)} · ${a.capacity ? tr('{n} inscrits sur {max}', { n: taken, max: a.capacity }) : tr('{n} inscrits', { n: taken })}${c?.waiting ? ` · ${tr('{n} en attente', { n: c.waiting })}` : ''}`;
  };
  return (
    <>
      <PageHead title={tr('Activités')} intro={tr('Pour les afficher sur le site, choisissez « Activités » comme origine d’un bloc Agenda.')}>
        {canEdit && <Button variant="primary" icon={<Plus size={16} />} busy={create.isPending} onClick={() => create.mutate(undefined, { onSuccess: (a) => navigate(`/activites/${a._id}`), onError: showError })}>{tr('Nouvelle activité')}</Button>}
      </PageHead>
      <Loader query={list}>
        {() => list.data!.length ? (
          <ul className="list">
            {list.data!.map((a) => (
              <li key={a._id}><span><Link to={`/activites/${a._id}`}>{a.title}</Link> <small>{summary(a)}</small></span>
                {canEdit && <div className="row"><Link className="btn" to={`/activites/${a._id}/inscriptions`}><Users size={15} />{tr('Inscriptions')}</Link><Button variant="ghost" icon={<Trash2 size={16} />} aria-label={tr('Supprimer {name}', { name: a.title })} onClick={async () => { if (await confirmAction({ title: tr('Supprimer « {name} »?', { name: a.title }), text: tr('L’activité et toutes ses inscriptions seront supprimées définitivement. Les inscrits ne sont pas avisés.'), action: tr('Supprimer'), danger: true })) remove.mutate(a._id, { onError: showError }); }} /></div>}
              </li>
            ))}
          </ul>
        ) : <Empty>{tr('Aucune activité.')}</Empty>}
      </Loader>
    </>
  );
}

function ActivityTranslation({ activity, lang, onChange }: { activity: Activity; lang: Lang; onChange: (translations: Activity['translations']) => void }) {
  const own = activity.translations?.[lang] ?? { title: '', place: '', description: '' };
  const set = (patch: Partial<typeof own>) => onChange({ ...activity.translations, [lang]: { ...own, ...patch } });
  return (
    <section className="card">
      <h2>{tr('Version : {lang}', { lang: LANG_NAMES[lang] })}</h2>
      <TextField label={tr('Titre')} value={own.title} placeholder={activity.title} onChange={(title) => set({ title })} />
      <TextField label={tr('Lieu')} value={own.place} placeholder={activity.place} onChange={(place) => set({ place })} />
      <TextArea label={tr('Description')} value={own.description} onChange={(description) => set({ description })} />
    </section>
  );
}

function ActivityForm({ activity }: { activity: Activity }) {
  const { d, setD, dirty, rev, saved, reload } = useDraft(activity);
  const canEdit = useCan('ecriture');
  const second = useSecondLang();
  const mail = useApi<{ configured: boolean; links: boolean }>('mail');
  const save = useAction((a: Activity) => api.put<Activity>(`/api/activities/${a._id}`, a), 'activities', 'registrations');
  const submit = (updatedAt = d.updatedAt) => {
    if (!canEdit || save.isPending) return;
    save.mutate({ ...d, updatedAt }, { onSuccess: (a) => { saved(a, d); toast(tr('Activité enregistrée')); }, onError: (e) => void saveFailed(e, submit, async () => reload(await api.get<Activity>(`/api/activities/${activity._id}`))) });
  };
  useUnsaved(dirty, () => submit());
  return (
    <>
      <PageHead title={d.title || tr('Activité')}>
        {canEdit && <Link className="btn" to="inscriptions"><Users size={15} />{tr('Inscriptions')}</Link>}
        {canEdit && <Button variant="primary" busy={save.isPending} onClick={() => submit()}>{tr('Enregistrer')}</Button>}
      </PageHead>
      <fieldset key={rev} className="plain split" disabled={!canEdit}>
        <div>
          <TextField label={tr('Titre')} value={d.title} onChange={(title) => setD({ ...d, title })} />
          <div className="two">
            <TextField label={tr('Date')} type="date" value={d.date} onChange={(date) => setD({ ...d, date })} />
            <TextField label={tr('Date de fin')} type="date" value={d.endDate} onChange={(endDate) => setD({ ...d, endDate })} />
            <TextField label={tr('Heure')} type="time" value={d.time} onChange={(time) => setD({ ...d, time })} />
            <TextField label={tr('Lieu')} value={d.place} onChange={(place) => setD({ ...d, place })} />
          </div>
          <TextArea label={tr('Description')} rows={6} value={d.description} onChange={(description) => setD({ ...d, description })} />
          {second && <ActivityTranslation activity={d} lang={second} onChange={(translations) => setD({ ...d, translations })} />}
        </div>
        <div>
          <Toggle label={tr('Inscriptions ouvertes')} checked={d.open} onChange={(open) => setD({ ...d, open })} />
          <SelectField label={tr('Qui peut s’inscrire')} value={d.access} options={[{ value: 'members', label: tr('Les membres seulement') }, { value: 'public', label: tr('Tout le monde (nom et courriel)') }]} onChange={(access) => setD({ ...d, access: access as Activity['access'] })} />
          <NumberField label={tr('Nombre de places')} min={0} max={100000} value={d.capacity} help={tr('0 : illimité. Les personnes en trop vont sur la liste d’attente.')} onChange={(capacity) => setD({ ...d, capacity })} />
          <NumberField label={tr('Personnes par inscription (maximum)')} min={1} max={50} value={d.maxPersons ?? 1} help={tr('Au-delà de 1, le formulaire demande le nombre de personnes.')} onChange={(maxPersons) => setD({ ...d, maxPersons })} />
          <TextField label={tr('Dernier jour pour s’inscrire')} type="date" value={d.deadline} help={tr('Vide : le jour de l’activité.')} onChange={(deadline) => setD({ ...d, deadline })} />
          <SelectField label={tr('Rappel par courriel')} value={String(d.reminderDays ?? 0)} options={[{ value: '0', label: tr('Aucun') }, { value: '1', label: tr('La veille') }, { value: '2', label: tr('2 jours avant') }, { value: '7', label: tr('7 jours avant') }]} onChange={(days) => setD({ ...d, reminderDays: Number(days) as Activity['reminderDays'] })} />
          {mail.data && !(mail.data.configured && mail.data.links) && <p className="hint">{tr('Aucun courriel (confirmation ou rappel) ne sera envoyé : il faut un serveur SMTP (« Réglages ») et PUBLIC_URL.')}</p>}
        </div>
      </fieldset>
    </>
  );
}
export function ActivityEditor() {
  const { id } = useParams();
  const activity = useApi<Activity>(`activities/${id}`);
  return <Loader query={activity}>{() => <ActivityForm key={id} activity={activity.data!} />}</Loader>;
}

export function ActivityRegistrations() {
  const { id } = useParams();
  const activity = useApi<Activity>(`activities/${id}`);
  const list = useApi<Registration[]>(`activities/${id}/registrations`);
  const remove = useAction((r: string) => api.del(`/api/registrations/${r}`), 'activities', 'registrations');
  return (
    <>
      <PageHead title={tr('Inscriptions : {n}', { n: activity.data?.title ?? '' })}>
        <Link className="btn" to={`/activites/${id}`}>{tr('Modifier l’activité')}</Link>
        <Button icon={<Download size={15} />} onClick={() => download(`/api/activities/${id}/registrations.csv`)}>{tr('Exporter en CSV')}</Button>
      </PageHead>
      <Loader query={list}>
        {() => !list.data!.length ? <Empty>{tr('Aucune inscription pour l’instant.')}</Empty> : (
          <div className="scroll"><table>
            <thead><tr><th>{tr('Reçue')}</th><th>{tr('Nom')}</th><th>{tr('Courriel')}</th><th>{tr('Téléphone')}</th><th>{tr('Personnes')}</th><th>{tr('Note')}</th><th>{tr('Statut')}</th><th><span className="sr">{tr('Actions')}</span></th></tr></thead>
            <tbody>{list.data!.map((r) => <tr key={r._id}><td>{fmtDate(r.createdAt)}</td><td>{r.name}</td><td>{r.email}</td><td>{r.phone || '—'}</td><td>{r.persons ?? 1}</td><td>{r.note || '—'}</td><td>{r.status === 'confirmed' ? tr('Confirmée') : tr('En attente')}</td><td className="row-actions"><Button variant="ghost" icon={<Trash2 size={15} />} aria-label={tr('Retirer {name}', { name: r.name })} onClick={async () => { if (await confirmAction({ title: tr('Retirer « {name} »?', { name: r.name }), text: tr('La place libérée va à la liste d’attente.'), action: tr('Retirer'), danger: true })) remove.mutate(r._id, { onError: showError }); }} /></td></tr>)}</tbody>
          </table></div>
        )}
      </Loader>
    </>
  );
}
