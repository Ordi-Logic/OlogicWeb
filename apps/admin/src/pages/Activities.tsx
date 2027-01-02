import { Download, Plus, Repeat, Trash2, Users } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { LANG_NAMES, MAX_REPEATS, repeatDates, type Activity, type Lang, type Registration, type RegistrationStatus } from '@ologic/shared';
import { api, useAction, useApi, useCan } from '../api';
import { Button, confirmAction, download, Empty, fmtDate, Loader, Modal, NumberField, PageHead, SelectField, showError, TextArea, TextField, toast, Toggle } from '../ui';
import { FieldList, FieldTranslations, nameFields, showValue } from '../components/FormFields';
import { useSecondLang } from '../components/Translations';
import { locale, tr } from '../i18n';
import { saveFailed, useDraft, useUnsaved } from '../components/Unsaved';
import { ProNotice } from '../components/ProNotice';

type Counts = Record<string, Record<RegistrationStatus, number>>;
const day = (value: string) => new Date(`${value}T00:00:00Z`).toLocaleDateString(locale, { timeZone: 'UTC', year: 'numeric', month: 'long', day: 'numeric' });
const today = () => new Date().toLocaleDateString('sv');

export function Activities() {
  const list = useApi<Activity[]>('activities');
  const counts = useApi<Counts>('registrations/counts');
  const canEdit = useCan('activites');
  const navigate = useNavigate();
  const create = useAction(() => api.post<Activity>('/api/activities', { title: tr('Nouvelle activité'), date: today() }), 'activities');
  const remove = useAction((id: string) => api.del(`/api/activities/${id}`), 'activities', 'registrations');
  const toggle = useAction((a: Activity) => api.put<Activity>(`/api/activities/${a._id}`, a), 'activities');
  // La case suit le clic sans attendre la réponse.
  const [clicked, setClicked] = useState<{ id: string; open: boolean } | null>(null);
  const setOpen = (a: Activity, open: boolean) => {
    setClicked({ id: a._id, open });
    toggle.mutate({ ...a, open }, { onError: showError, onSettled: () => setClicked(null) });
  };
  const summary = (a: Activity) => {
    const c = counts.data?.[a._id];
    const taken = c?.confirmed ?? 0;
    return `${day(a.date)} · ${a.capacity ? tr('{n} inscrits sur {max}', { n: taken, max: a.capacity }) : tr('{n} inscrits', { n: taken })}${c?.waiting ? ` · ${tr('{n} en attente', { n: c.waiting })}` : ''}`;
  };
  return (
    <>
      <PageHead title={tr('Activités')} intro={tr('Pour les afficher sur le site, ajoutez un bloc Activité, ou choisissez « Activités » comme origine d’un bloc Agenda.')}>
        {canEdit && <Button variant="primary" icon={<Plus size={16} />} busy={create.isPending} onClick={() => create.mutate(undefined, { onSuccess: (a) => navigate(`/activites/${a._id}`), onError: showError })}>{tr('Nouvelle activité')}</Button>}
      </PageHead>
      <Loader query={list}>
        {() => list.data!.length ? (
          <ul className="list">
            {list.data!.map((a) => (
              <li key={a._id}><span><Link to={`/activites/${a._id}`}>{a.title}</Link> <small>{summary(a)}{a.google && ` · ${a.google.removed ? tr('Annulée dans Google Agenda') : tr('Google Agenda')}`}</small></span>
                {canEdit && <div className="row">{!a.google?.removed && <Toggle label={tr('Inscriptions ouvertes')} checked={clicked?.id === a._id ? clicked.open : a.open} disabled={!!clicked} onChange={(open) => setOpen(a, open)} />}<Link className="btn" to={`/activites/${a._id}/inscriptions`}><Users size={15} />{tr('Inscriptions')}</Link><Button variant="ghost" icon={<Trash2 size={16} />} aria-label={tr('Supprimer {name}', { name: a.title })} onClick={async () => { if (await confirmAction({ title: tr('Supprimer « {name} »?', { name: a.title }), text: `${tr('L’activité et toutes ses inscriptions seront supprimées définitivement. Les inscrits ne sont pas avisés.')}${a.google && !a.google.removed ? ` ${tr('Elle sera recréée à la prochaine synchronisation tant que l’événement est dans Google Agenda.')}` : ''}`, action: tr('Supprimer'), danger: true })) remove.mutate(a._id, { onError: showError }); }} /></div>}
              </li>
            ))}
          </ul>
        ) : <Empty>{tr('Aucune activité.')}</Empty>}
      </Loader>
    </>
  );
}

function ActivityTranslation({ activity, lang, onChange }: { activity: Activity; lang: Lang; onChange: (translations: Activity['translations']) => void }) {
  const own = activity.translations?.[lang] ?? { title: '', place: '', description: '', category: '', fields: {} };
  const set = (patch: Partial<typeof own>) => onChange({ ...activity.translations, [lang]: { ...own, ...patch } });
  return (
    <section className="card">
      <h2>{tr('Version : {lang}', { lang: LANG_NAMES[lang] })}</h2>
      <TextField label={tr('Titre')} value={own.title} placeholder={activity.title} onChange={(title) => set({ title })} />
      <TextField label={tr('Lieu')} value={own.place} placeholder={activity.place} onChange={(place) => set({ place })} />
      {activity.category && <TextField label={tr('Catégorie')} value={own.category ?? ''} placeholder={activity.category} onChange={(category) => set({ category })} />}
      <TextArea label={tr('Description')} value={own.description} onChange={(description) => set({ description })} />
      <FieldTranslations fields={activity.fields ?? []} texts={own.fields ?? {}} onChange={(fields) => set({ fields })} />
    </section>
  );
}

/** Choix de la série : fréquence, dernier jour, puis les dates à garder. */
function RepeatDialog({ activity, onClose }: { activity: Activity; onClose: () => void }) {
  const [every, setEvery] = useState(7);
  const [until, setUntil] = useState('');
  const [skipped, setSkipped] = useState<string[]>([]);
  const dates = repeatDates(activity.date, every, until, today());
  const chosen = dates.filter((d) => !skipped.includes(d));
  const repeat = useAction((list: string[]) => api.post<{ created: number; skipped: number }>(`/api/activities/${activity._id}/repeat`, { dates: list }), 'activities');
  const create = () => repeat.mutate(chosen, {
    onSuccess: (r) => { toast(`${tr('Activités créées : {n}', { n: r.created })}${r.skipped ? ` · ${tr('déjà présentes : {n}', { n: r.skipped })}` : ''}`); onClose(); },
    onError: showError,
  });
  return (
    <Modal title={tr('Répéter « {name} »', { name: activity.title })} onClose={onClose}
      footer={<Button variant="primary" busy={repeat.isPending} disabled={!chosen.length} onClick={create}>{tr('Créer les activités ({n})', { n: chosen.length })}</Button>}>
      <SelectField label={tr('Fréquence')} value={String(every)} options={[{ value: '7', label: tr('Chaque semaine') }, { value: '14', label: tr('Aux deux semaines') }]} onChange={(v) => setEvery(Number(v))} />
      <TextField label={tr('Jusqu’au (inclus)')} type="date" value={until} help={tr('Au plus {n} activités à la fois. Les inscriptions ne sont pas copiées.', { n: MAX_REPEATS })} onChange={setUntil} />
      {until && !dates.length && <p className="hint">{tr('Aucune date dans cette période.')}</p>}
      <ul className="list">
        {dates.map((d) => (
          <li key={d}><label><input type="checkbox" checked={!skipped.includes(d)} onChange={(e) => setSkipped(e.target.checked ? skipped.filter((s) => s !== d) : [...skipped, d])} /> {day(d)}</label></li>
        ))}
      </ul>
    </Modal>
  );
}

function ActivityForm({ activity }: { activity: Activity }) {
  const { d, setD, dirty, rev, saved, reload } = useDraft(activity);
  const canEdit = useCan('activites');
  const second = useSecondLang();
  const mail = useApi<{ configured: boolean; links: boolean }>('mail');
  const all = useApi<Activity[]>('activities');
  const categories = [...new Set((all.data ?? []).map((a) => a.category).filter(Boolean))].sort((x, y) => x.localeCompare(y));
  const save = useAction((a: Activity) => api.put<Activity>(`/api/activities/${a._id}`, a), 'activities', 'registrations');
  const submit = (updatedAt = d.updatedAt) => {
    if (!canEdit || save.isPending) return;
    save.mutate({ ...d, fields: nameFields(d.fields ?? []), updatedAt }, { onSuccess: (a) => { saved(a, d); toast(tr('Activité enregistrée')); }, onError: (e) => void saveFailed(e, submit, async () => reload(await api.get<Activity>(`/api/activities/${activity._id}`))) });
  };
  useUnsaved(dirty, () => submit());
  const [repeating, setRepeating] = useState(false);
  return (
    <>
      <PageHead title={d.title || tr('Activité')}>
        {canEdit && <Link className="btn" to="inscriptions"><Users size={15} />{tr('Inscriptions')}</Link>}
        {canEdit && !d.google && <Button icon={<Repeat size={15} />} disabled={dirty} title={dirty ? tr('Enregistrez d’abord vos modifications.') : undefined} onClick={() => setRepeating(true)}>{tr('Répéter')}</Button>}
        {canEdit && <Button variant="primary" busy={save.isPending} onClick={() => submit()}>{tr('Enregistrer')}</Button>}
      </PageHead>
      <fieldset key={rev} className="plain split" disabled={!canEdit}>
        <div>
          {d.google && <p className="hint">{d.google.removed ? tr('Annulée dans Google Agenda : elle n’est plus affichée sur le site. Avisez les inscrits par « Courriels ».') : tr('Importée de Google Agenda : modifiez le titre, les dates, les heures, le lieu et la description là-bas.')}</p>}
          <fieldset className="plain" disabled={!!d.google}>
          <TextField label={tr('Titre')} value={d.title} onChange={(title) => setD({ ...d, title })} />
          <div className="two">
            <TextField label={tr('Date')} type="date" value={d.date} onChange={(date) => setD({ ...d, date })} />
            <TextField label={tr('Date de fin')} type="date" value={d.endDate} onChange={(endDate) => setD({ ...d, endDate })} />
            <TextField label={tr('Heure')} type="time" value={d.time} onChange={(time) => setD({ ...d, time })} />
            <TextField label={tr('Heure de fin')} type="time" value={d.endTime ?? ''} onChange={(endTime) => setD({ ...d, endTime })} />
            <TextField label={tr('Lieu')} value={d.place} onChange={(place) => setD({ ...d, place })} />
          </div>
          <TextArea label={tr('Description')} rows={6} value={d.description} onChange={(description) => setD({ ...d, description })} />
          </fieldset>
          <TextField label={tr('Catégorie')} list="activity-categories" maxLength={80} value={d.category ?? ''} help={tr('Facultative. Les blocs Agenda et Activité peuvent filtrer dessus.')} onChange={(category) => setD({ ...d, category })} />
          <datalist id="activity-categories">{categories.map((c) => <option key={c} value={c} />)}</datalist>
          <h2>{tr('Formulaire d’inscription')}</h2>
          <p className="hint">{tr('Le nom, le courriel, le téléphone et la note sont toujours proposés. Ajoutez ici vos propres questions.')}</p>
          <ProNotice feature="activities-pro" />
          <FieldList fields={d.fields ?? []} onChange={(fields) => setD({ ...d, fields })} />
          {second && <ActivityTranslation activity={d} lang={second} onChange={(translations) => setD({ ...d, translations })} />}
        </div>
        <div>
          <Toggle label={tr('Inscriptions ouvertes')} checked={d.open} disabled={d.google?.removed} onChange={(open) => setD({ ...d, open })} />
          <SelectField label={tr('Qui peut s’inscrire')} value={d.access} options={[{ value: 'members', label: tr('Les membres seulement') }, { value: 'public', label: tr('Tout le monde (nom et courriel)') }]} onChange={(access) => setD({ ...d, access: access as Activity['access'] })} />
          <NumberField label={tr('Nombre de places')} min={0} max={100000} value={d.capacity} help={tr('0 : illimité. Les personnes en trop vont sur la liste d’attente.')} onChange={(capacity) => setD({ ...d, capacity })} />
          <NumberField label={tr('Personnes par inscription (maximum)')} min={1} max={50} value={d.maxPersons ?? 1} help={tr('Au-delà de 1, le formulaire demande le nombre de personnes.')} onChange={(maxPersons) => setD({ ...d, maxPersons })} />
          <TextField label={tr('Dernier jour pour s’inscrire')} type="date" value={d.deadline} help={tr('Vide : le jour de l’activité.')} onChange={(deadline) => setD({ ...d, deadline })} />
          <SelectField label={tr('Rappel par courriel')} value={String(d.reminderDays ?? 0)} options={[{ value: '0', label: tr('Aucun') }, { value: '1', label: tr('La veille') }, { value: '2', label: tr('2 jours avant') }, { value: '7', label: tr('7 jours avant') }]} onChange={(days) => setD({ ...d, reminderDays: Number(days) as Activity['reminderDays'] })} />
          {mail.data && !(mail.data.configured && mail.data.links) && <p className="hint">{tr('Aucun courriel (confirmation ou rappel) ne sera envoyé : il faut un serveur SMTP et l’adresse publique du site (« Réglages »).')}</p>}
        </div>
      </fieldset>
      {repeating && <RepeatDialog activity={d} onClose={() => setRepeating(false)} />}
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
  const fields = activity.data?.fields ?? [];
  return (
    <>
      <PageHead title={tr('Inscriptions : {n}', { n: activity.data?.title ?? '' })}>
        <Link className="btn" to={`/activites/${id}`}>{tr('Modifier l’activité')}</Link>
        <Button icon={<Download size={15} />} onClick={() => download(`/api/activities/${id}/registrations.csv`)}>{tr('Exporter en CSV')}</Button>
      </PageHead>
      <Loader query={list}>
        {() => !list.data!.length ? <Empty>{tr('Aucune inscription pour l’instant.')}</Empty> : (
          <div className="scroll"><table>
            <thead><tr><th>{tr('Reçue')}</th><th>{tr('Nom')}</th><th>{tr('Courriel')}</th><th>{tr('Téléphone')}</th><th>{tr('Personnes')}</th><th>{tr('Note')}</th>{fields.map((f) => <th key={f.id}>{f.label}</th>)}<th>{tr('Statut')}</th><th><span className="sr">{tr('Actions')}</span></th></tr></thead>
            <tbody>{list.data!.map((r) => <tr key={r._id}><td>{fmtDate(r.createdAt)}</td><td>{r.name}</td><td>{r.email}</td><td>{r.phone || '—'}</td><td>{r.persons ?? 1}</td><td>{r.note || '—'}</td>{fields.map((f) => <td key={f.id} className="pre">{showValue(r.answers?.[f.name]) || '—'}</td>)}<td>{r.status === 'confirmed' ? tr('Confirmée') : tr('En attente')}</td><td className="row-actions"><Button variant="ghost" icon={<Trash2 size={15} />} aria-label={tr('Retirer {name}', { name: r.name })} onClick={async () => { if (await confirmAction({ title: tr('Retirer « {name} »?', { name: r.name }), text: tr('La place libérée va à la liste d’attente.'), action: tr('Retirer'), danger: true })) remove.mutate(r._id, { onError: showError }); }} /></td></tr>)}</tbody>
          </table></div>
        )}
      </Loader>
    </>
  );
}
