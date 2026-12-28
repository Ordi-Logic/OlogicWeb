import { ChartColumn, Download, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router';
import { isChoice, LANG_NAMES, POLL_ACCESS, POLL_FIELD_TYPES, POLL_RESULTS, type FormField, type Lang, type Poll, type PollTally } from '@ologic/shared';
import { api, useAction, useApi, useCan } from '../api';
import { Button, confirmAction, download, Empty, Loader, PageHead, SelectField, showError, TextArea, TextField, toast, Toggle } from '../ui';
import { FieldList, FieldTranslations, nameFields } from '../components/FormFields';
import { useSecondLang } from '../components/Translations';
import { saveFailed, useDraft, useUnsaved } from '../components/Unsaved';
import { tr } from '../i18n';

const ACCESS: Record<(typeof POLL_ACCESS)[number], string> = { members: tr('Les membres connectés'), public: tr('Tout le monde') };
const RESULTS: Record<(typeof POLL_RESULTS)[number], string> = { voted: tr('Après avoir voté'), closed: tr('Après la clôture'), never: tr('Jamais (administration seulement)') };

export function Polls() {
  const polls = useApi<Poll[]>('polls');
  const counts = useApi<Record<string, number>>('polls/counts');
  const canEdit = useCan('ecriture');
  const navigate = useNavigate();
  const create = useAction(() => api.post<Poll>('/api/polls', { name: tr('Nouveau sondage') }), 'polls', 'editor');
  const remove = useAction((id: string) => api.del(`/api/polls/${id}`), 'polls', 'editor');
  return (
    <>
      <PageHead title={tr('Sondages')}>{canEdit && <Button variant="primary" icon={<Plus size={16} />} busy={create.isPending} onClick={() => create.mutate(undefined, { onSuccess: (p) => navigate(`/sondages/${p._id}`), onError: showError })}>{tr('Nouveau sondage')}</Button>}</PageHead>
      <Loader query={polls}>
        {() => polls.data!.length ? (
          <ul className="list">
            {polls.data!.map((p) => (
              <li key={p._id}><span><Link to={`/sondages/${p._id}`}>{p.name}</Link> <small>{tr('Votes : {n}', { n: counts.data?.[p._id] ?? 0 })}</small></span>
                {canEdit && <div className="row"><Link className="btn" to={`/sondages/${p._id}/resultats`}><ChartColumn size={15} />{tr('Résultats')}</Link><Button variant="ghost" icon={<Trash2 size={16} />} aria-label={tr('Supprimer {name}', { name: p.name })} onClick={async () => { if (await confirmAction({ title: tr('Supprimer « {name} »?', { name: p.name }), text: tr('Le sondage et tous ses votes seront supprimés définitivement.'), action: tr('Supprimer'), danger: true })) remove.mutate(p._id, { onError: showError }); }} /></div>}
              </li>
            ))}
          </ul>
        ) : <Empty>{tr('Aucun sondage.')}</Empty>}
      </Loader>
    </>
  );
}

/** Textes du sondage dans la seconde langue; un champ vide reprend l'original. */
function PollTranslation({ poll, lang, onChange }: { poll: Poll; lang: Lang; onChange: (translations: Poll['translations']) => void }) {
  const own = poll.translations?.[lang] ?? { name: '', description: '', fields: {} };
  const set = (patch: Partial<typeof own>) => onChange({ ...poll.translations, [lang]: { ...own, ...patch } });
  return (
    <section className="card">
      <h2>{tr('Version : {lang}', { lang: LANG_NAMES[lang] })}</h2>
      <TextField label={tr('Titre')} value={own.name} placeholder={poll.name} onChange={(name) => set({ name })} />
      <TextArea label={tr('Description')} value={own.description} onChange={(description) => set({ description })} />
      <FieldTranslations fields={poll.fields} texts={own.fields} onChange={(fields) => set({ fields })} />
    </section>
  );
}

function Builder({ poll }: { poll: Poll }) {
  const { d, setD, dirty, rev, saved, reload } = useDraft(poll);
  const canEdit = useCan('ecriture');
  const save = useAction((p: Poll) => api.put<Poll>(`/api/polls/${p._id}`, p), 'polls', 'editor');
  const second = useSecondLang();
  const submit = (updatedAt = d.updatedAt) => {
    if (!canEdit || save.isPending) return;
    save.mutate({ ...d, fields: nameFields(d.fields), updatedAt }, { onSuccess: (p) => { saved(p, d); toast(tr('Sondage enregistré')); }, onError: (e) => void saveFailed(e, submit, async () => reload(await api.get<Poll>(`/api/polls/${poll._id}`))) });
  };
  useUnsaved(dirty, () => submit());
  return (
    <>
      <PageHead title={d.name || tr('Sondage')}>
        {canEdit && <Link className="btn" to="resultats"><ChartColumn size={15} />{tr('Résultats')}</Link>}
        <a className="btn" href={`/sondages/${d._id}`} target="_blank" rel="noreferrer">{tr('Voir la page')}</a>
        {canEdit && <Button icon={<Download size={15} />} onClick={() => download(`/api/export?scope=polls&id=${d._id}`)}>{tr('Exporter')}</Button>}
        {canEdit && <Button variant="primary" busy={save.isPending} onClick={() => submit()}>{tr('Enregistrer')}</Button>}
      </PageHead>
      <fieldset key={rev} className="plain split" disabled={!canEdit}>
        <div>
          <FieldList fields={d.fields} types={POLL_FIELD_TYPES} onChange={(fields: FormField[]) => setD({ ...d, fields })} />
          {second && <PollTranslation poll={d} lang={second} onChange={(translations) => setD({ ...d, translations })} />}
        </div>
        <div>
          <TextField label={tr('Titre')} value={d.name} onChange={(name) => setD({ ...d, name })} />
          <TextArea label={tr('Description')} value={d.description} onChange={(description) => setD({ ...d, description })} />
          <SelectField label={tr('Qui peut voter')} value={d.access} options={POLL_ACCESS.map((v) => ({ value: v, label: ACCESS[v] }))} onChange={(access) => setD({ ...d, access: access as Poll['access'] })} />
          <p className="hint">{d.access === 'members' ? tr('Un vote par compte.') : tr('Un vote par navigateur pour les visiteurs, avec vérification anti-robot : une personne déterminée peut voter plusieurs fois.')}</p>
          <SelectField label={tr('Résultats montrés aux votants')} value={d.results} options={POLL_RESULTS.map((v) => ({ value: v, label: RESULTS[v] }))} onChange={(results) => setD({ ...d, results: results as Poll['results'] })} />
          <Toggle label={tr('Vote ouvert')} checked={d.open} onChange={(open) => setD({ ...d, open })} />
          <TextField type="date" label={tr('Dernier jour pour voter')} help={tr('Vide : sans limite.')} value={d.closesOn} onChange={(closesOn) => setD({ ...d, closesOn })} />
        </div>
      </fieldset>
    </>
  );
}
export function PollEditor() {
  const { id } = useParams();
  const poll = useApi<Poll>(`polls/${id}`);
  return <Loader query={poll}>{() => <Builder key={id} poll={poll.data!} />}</Loader>;
}

type Results = PollTally & { texts: Record<string, string[]> };
export function PollResults() {
  const { id } = useParams();
  const poll = useApi<Poll>(`polls/${id}`);
  const results = useApi<Results>(`polls/${id}/results`);
  const reset = useAction(() => api.del(`/api/polls/${id}/votes`), 'polls');
  const data = results.data;
  return (
    <>
      <PageHead title={tr('Résultats : {n}', { n: poll.data?.name ?? '' })}>
        <Link className="btn" to={`/sondages/${id}`}>{tr('Modifier le sondage')}</Link>
        <Button icon={<Download size={15} />} onClick={() => download(`/api/polls/${id}/votes.csv`)}>{tr('Exporter en CSV')}</Button>
        <Button icon={<RotateCcw size={15} />} disabled={!data?.total} onClick={async () => { if (await confirmAction({ title: tr('Remettre à zéro?'), text: tr('Tous les votes seront supprimés définitivement, et chacun pourra voter de nouveau.'), action: tr('Remettre à zéro'), danger: true })) reset.mutate(undefined, { onError: showError }); }}>{tr('Remettre à zéro')}</Button>
      </PageHead>
      <Loader query={poll.data ? results : poll}>
        {() => !data?.total ? <Empty>{tr('Aucun vote pour l’instant.')}</Empty> : (
          <>
            <p>{tr('Votes : {n}', { n: data.total })}</p>
            {poll.data!.fields.map((f) => (
              <section key={f.id} className="card">
                <h2>{f.label}</h2>
                {isChoice(f) ? (
                  <table>
                    <thead><tr><th>{tr('Choix')}</th><th>{tr('Votes')}</th><th>%</th></tr></thead>
                    <tbody>{f.options.map((o, i) => <tr key={o}><td>{o}</td><td>{data.counts[f.name]?.[i] ?? 0}</td><td>{data.answered[f.name] ? Math.round(((data.counts[f.name]?.[i] ?? 0) / data.answered[f.name]) * 100) : 0} %</td></tr>)}</tbody>
                  </table>
                ) : data.texts[f.name]?.length ? <ul>{data.texts[f.name].map((text, i) => <li key={i} className="pre">{text}</li>)}</ul> : <Empty>{tr('Aucune réponse.')}</Empty>}
              </section>
            ))}
          </>
        )}
      </Loader>
    </>
  );
}
