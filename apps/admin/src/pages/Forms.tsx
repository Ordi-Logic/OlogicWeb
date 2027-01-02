import { Download, Inbox, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { type Form, type FormField, LANG_NAMES, type Lang } from '@ologic/shared';
import { api, useAction, useApi, useCan } from '../api';
import { Button, confirmAction, download, Empty, fmtDate, Loader, PageHead, showError, TextArea, TextField, toast, Toggle } from '../ui';
import { FieldList, FieldTranslations, nameFields, showValue } from '../components/FormFields';
import { useSecondLang } from '../components/Translations';
import { saveFailed, useDraft, useUnsaved } from '../components/Unsaved';
import { tr } from '../i18n';

export function Forms() {
  const forms = useApi<Form[]>('forms');
  const canEdit = useCan('web');
  const navigate = useNavigate();
  const create = useAction(() => api.post<Form>('/api/forms', { name: tr('Nouveau formulaire') }), 'forms', 'editor');
  const remove = useAction((id: string) => api.del(`/api/forms/${id}`), 'forms', 'editor');
  return (
    <>
      <PageHead title={tr('Formulaires')} intro={tr('Pour que les visiteurs vous écrivent. Affichez un formulaire en ajoutant un bloc Formulaire à une page.')}>{canEdit && <Button variant="primary" icon={<Plus size={16} />} busy={create.isPending} onClick={() => create.mutate(undefined, { onSuccess: (f) => navigate(`/formulaires/${f._id}`), onError: showError })}>{tr('Nouveau formulaire')}</Button>}</PageHead>
      <Loader query={forms}>
        {() => forms.data!.length ? (
          <ul className="list">
            {forms.data!.map((f) => (
              <li key={f._id}><span><Link to={`/formulaires/${f._id}`}>{f.name}</Link> <small>{f.fields.length} {tr('champs')}</small></span>
                {canEdit && <div className="row"><Link className="btn" to={`/formulaires/${f._id}/reponses`}><Inbox size={15} />{tr('Réponses')}</Link><Button variant="ghost" icon={<Trash2 size={16} />} aria-label={tr('Supprimer {name}', { name: f.name })} onClick={async () => { if (await confirmAction({ title: tr('Supprimer « {name} »?', { name: f.name }), text: tr('Le formulaire et toutes ses réponses seront supprimés définitivement.'), action: tr('Supprimer'), danger: true })) remove.mutate(f._id, { onError: showError }); }} /></div>}
              </li>
            ))}
          </ul>
        ) : <Empty>{tr('Aucun formulaire.')}</Empty>}
      </Loader>
    </>
  );
}

/** Textes du formulaire dans la seconde langue; un champ vide reprend l'original. Les réponses gardent les valeurs d'origine. */
function FormTranslation({ form, lang, onChange }: { form: Form; lang: Lang; onChange: (translations: Form['translations']) => void }) {
  const own = form.translations?.[lang] ?? { name: '', submitLabel: '', successMessage: '', fields: {} };
  const set = (patch: Partial<typeof own>) => onChange({ ...form.translations, [lang]: { ...own, ...patch } });
  return (
    <section className="card">
      <h2>{tr('Version : {lang}', { lang: LANG_NAMES[lang] })}</h2>
      <TextField label={tr('Texte du bouton d\'envoi')} value={own.submitLabel} placeholder={form.submitLabel} onChange={(submitLabel) => set({ submitLabel })} />
      <TextArea label={tr('Message après l\'envoi')} value={own.successMessage} onChange={(successMessage) => set({ successMessage })} />
      <FieldTranslations fields={form.fields} texts={own.fields} onChange={(fields) => set({ fields })} />
    </section>
  );
}

function Builder({ form }: { form: Form }) {
  const { d, setD, dirty, rev, saved, reload } = useDraft(form);
  const canEdit = useCan('web');
  const save = useAction((f: Form) => api.put<Form>(`/api/forms/${f._id}`, f), 'forms', 'editor');
  const mail = useApi<{ configured: boolean }>('mail');
  const second = useSecondLang();
  const admin = useCan('admin');
  const test = useAction(() => api.post<{ to: string }>('/api/mail/test'));
  const fields = (list: FormField[]) => setD({ ...d, fields: list });
  const submit = (updatedAt = d.updatedAt) => {
    if (!canEdit || save.isPending) return;
    save.mutate({ ...d, fields: nameFields(d.fields), updatedAt }, { onSuccess: (f) => { saved(f, d); toast(tr('Formulaire enregistré')); }, onError: (e) => void saveFailed(e, submit, async () => reload(await api.get<Form>(`/api/forms/${form._id}`))) });
  };
  useUnsaved(dirty, () => submit());
  return (
    <>
      <PageHead title={d.name || tr('Formulaire')}>
        {canEdit && <Link className="btn" to="reponses"><Inbox size={15} />{tr('Réponses')}</Link>}
        {canEdit && <Button icon={<Download size={15} />} onClick={() => download(`/api/export?scope=forms&id=${d._id}`)}>{tr('Exporter')}</Button>}
        {canEdit && <Button variant="primary" busy={save.isPending} onClick={() => submit()}>{tr('Enregistrer')}</Button>}
      </PageHead>
      <fieldset key={rev} className="plain split" disabled={!canEdit}>
        <div>
          <FieldList fields={d.fields} onChange={fields} />
          {second && <FormTranslation form={d} lang={second} onChange={(translations) => setD({ ...d, translations })} />}
        </div>
        <div>
          <TextField label={tr('Nom du formulaire')} value={d.name} onChange={(name) => setD({ ...d, name })} />
          <TextField label={tr('Texte du bouton d\'envoi')} value={d.submitLabel} onChange={(submitLabel) => setD({ ...d, submitLabel })} />
          <TextArea label={tr('Message après l\'envoi')} value={d.successMessage} onChange={(successMessage) => setD({ ...d, successMessage })} />
          <Toggle label={tr('Bloquer les envois automatiques (captcha)')} checked={d.captcha ?? false} onChange={(captcha) => setD({ ...d, captcha })} />
          <p className="hint">{tr('Vérification invisible, sans service tiers. Les visiteurs sans JavaScript ne pourront pas envoyer ce formulaire.')}</p>
          <TextField label={tr('Avertir par courriel')} type="email" value={d.notifyEmail ?? ''} help={mail.data?.configured === false ? tr('L\'envoi de courriels n\'est pas configuré : voir « Réglages ».') : tr('Adresse qui reçoit chaque réponse. Laissez vide pour ne rien envoyer.')} onChange={(notifyEmail) => setD({ ...d, notifyEmail })} />
          {admin && mail.data?.configured && <Button busy={test.isPending} onClick={() => test.mutate(undefined, { onSuccess: (r) => toast(tr('Courriel d’essai envoyé à {to}', { to: r.to })), onError: showError })}>{tr('Envoyer un essai à mon adresse')}</Button>}
        </div>
      </fieldset>
    </>
  );
}
export function FormEditor() {
  const { id } = useParams();
  const form = useApi<Form>(`forms/${id}`);
  return <Loader query={form}>{() => <Builder key={id} form={form.data!} />}</Loader>;
}

interface Submissions { items: { _id: string; values: Record<string, unknown>; page: string; createdAt: string }[]; total: number; pageSize: number }
export function FormResponses() {
  const { id } = useParams();
  const [page, setPage] = useState(1);
  const form = useApi<Form>(`forms/${id}`);
  const list = useApi<Submissions>(`forms/${id}/submissions?page=${page}`);
  // La dernière réponse de la page vient d'être supprimée.
  if (page > 1 && list.data?.items.length === 0) setPage(page - 1);
  const remove = useAction((s: string) => api.del(`/api/submissions/${s}`), 'forms');
  return (
    <>
      <PageHead title={tr('Réponses : {n}', { n: form.data?.name ?? '' })}><Link className="btn" to={`/formulaires/${id}`}>{tr('Modifier le formulaire')}</Link><Button icon={<Download size={15} />} onClick={() => download(`/api/forms/${id}/submissions.csv`)}>{tr('Exporter en CSV')}</Button></PageHead>
      <Loader query={form.data ? list : form}>
        {() => !list.data?.items.length ? <Empty>{tr('Aucune réponse pour l\'instant.')}</Empty> : (
          <>
            <div className="scroll"><table>
              <thead><tr><th>{tr('Reçue')}</th>{form.data!.fields.map((f) => <th key={f.id}>{f.label}</th>)}<th><span className="sr">{tr('Actions')}</span></th></tr></thead>
              <tbody>{list.data.items.map((s) => <tr key={s._id}><td>{fmtDate(s.createdAt)}</td>{form.data!.fields.map((f) => <td key={f.id} className="pre">{showValue(s.values[f.name])}</td>)}<td className="row-actions"><Button variant="ghost" icon={<Trash2 size={15} />} aria-label={tr('Supprimer la réponse')} onClick={async () => { if (await confirmAction({ title: tr('Supprimer cette réponse?'), text: tr('Elle sera supprimée définitivement.'), action: tr('Supprimer'), danger: true })) remove.mutate(s._id, { onError: showError }); }} /></td></tr>)}</tbody>
            </table></div>
            <Pager page={page} total={list.data.total} size={list.data.pageSize} onChange={setPage} />
          </>
        )}
      </Loader>
    </>
  );
}
export function Pager({ page, total, size, onChange }: { page: number; total: number; size: number; onChange: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / size));
  return <nav className="row pager" aria-label={tr('Pagination')}><Button disabled={page <= 1} onClick={() => onChange(page - 1)}>{tr('Précédent')}</Button><span>{tr('Page')} {page} {tr('sur')} {pages} ({total} {tr('éléments)')}</span><Button disabled={page >= pages} onClick={() => onChange(page + 1)}>{tr('Suivant')}</Button></nav>;
}
