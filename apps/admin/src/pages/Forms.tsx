import { ArrowDown, ArrowUp, Download, Inbox, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { FORM_FIELD_TYPES, newId, slugify, type Form, type FormField, LANG_NAMES, type Lang } from '@ologic/shared';
import { api, useAction, useApi, useCan } from '../api';
import { Button, confirmAction, download, Empty, fmtDate, Loader, moveItem, PageHead, SelectField, showError, TextArea, TextField, toast, Toggle } from '../ui';
import { useSecondLang } from '../components/Translations';
import { saveFailed, useDraft, useUnsaved } from '../components/Unsaved';
import { tr } from '../i18n';

const TYPES: Record<(typeof FORM_FIELD_TYPES)[number], string> = { text: tr('Texte court'), email: tr('Courriel'), tel: tr('Téléphone'), textarea: tr('Texte long'), select: tr('Liste déroulante'), radio: tr('Choix unique'), checkbox: tr('Case à cocher'), checkboxes: tr('Choix multiples'), date: tr('Date'), number: tr('Nombre') };
const HAS_OPTIONS = ['select', 'radio', 'checkboxes'];
/** Nom technique dérivé du libellé, unique dans la liste. */
export const fieldKey = (label: string, taken: string[]) => {
  const base = slugify(label).replace(/-/g, '_').replace(/^[^a-z]+/, '').slice(0, 36) || 'champ';
  let key = base;
  for (let n = 2; taken.includes(key); n++) key = `${base}_${n}`;
  return key;
};

export function Forms() {
  const forms = useApi<Form[]>('forms');
  const canEdit = useCan('ecriture');
  const navigate = useNavigate();
  const create = useAction(() => api.post<Form>('/api/forms', { name: tr('Nouveau formulaire') }), 'forms', 'editor');
  const remove = useAction((id: string) => api.del(`/api/forms/${id}`), 'forms', 'editor');
  return (
    <>
      <PageHead title={tr('Formulaires')}>{canEdit && <Button variant="primary" icon={<Plus size={16} />} busy={create.isPending} onClick={() => create.mutate(undefined, { onSuccess: (f) => navigate(`/formulaires/${f._id}`), onError: showError })}>{tr('Nouveau formulaire')}</Button>}</PageHead>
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

function FieldEditor({ f, onChange, onMove, onRemove }: { f: FormField; onChange: (f: FormField) => void; onMove: (by: number) => void; onRemove: () => void }) {
  // Texte brut pendant la saisie : une ligne vide en cours de frappe ne doit pas disparaître.
  const [options, setOptions] = useState(f.options.join('\n'));
  return (
    <fieldset className="item">
      <legend>{f.label || tr('Nouveau champ')}</legend>
      <div className="two">
        <TextField label={tr('Libellé')} value={f.label} onChange={(label) => onChange({ ...f, label })} />
        <SelectField label={tr('Type')} value={f.type} options={FORM_FIELD_TYPES.map((t) => ({ value: t, label: TYPES[t] }))} onChange={(type) => onChange({ ...f, type: type as FormField['type'] })} />
        {!['radio', 'checkbox', 'checkboxes', 'date'].includes(f.type) && <TextField label={tr('Texte indicatif')} value={f.placeholder} onChange={(placeholder) => onChange({ ...f, placeholder })} />}
        <TextField label={tr('Aide sous le champ')} value={f.help} onChange={(help) => onChange({ ...f, help })} />
      </div>
      {HAS_OPTIONS.includes(f.type) && <TextArea label={tr('Options, une par ligne')} value={options} onChange={(v) => { setOptions(v); onChange({ ...f, options: v.split('\n').map((x) => x.trim()).filter(Boolean) }); }} />}
      <div className="row spread">
        <div className="row"><Toggle label={tr('Obligatoire')} checked={f.required} onChange={(required) => onChange({ ...f, required })} /><Toggle label={tr('Demi-largeur')} checked={f.half} onChange={(half) => onChange({ ...f, half })} /></div>
        <div className="row"><Button variant="ghost" icon={<ArrowUp size={15} />} aria-label={tr('Monter {label}', { label: f.label })} onClick={() => onMove(-1)} /><Button variant="ghost" icon={<ArrowDown size={15} />} aria-label={tr('Descendre {label}', { label: f.label })} onClick={() => onMove(1)} /><Button variant="ghost" icon={<Trash2 size={15} />} aria-label={tr('Retirer {label}', { label: f.label })} onClick={onRemove} /></div>
      </div>
    </fieldset>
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
      {form.fields.map((f) => {
        const t = own.fields[f.id] ?? { label: '', placeholder: '', help: '', options: [] };
        const field = (patch: Partial<typeof t>) => set({ fields: { ...own.fields, [f.id]: { ...t, ...patch } } });
        return (
          <fieldset key={f.id} className="item">
            <legend>{f.label}</legend>
            <TextField label={tr('Libellé')} value={t.label} placeholder={f.label} onChange={(label) => field({ label })} />
            {f.placeholder && <TextField label={tr('Texte indicatif')} value={t.placeholder} placeholder={f.placeholder} onChange={(placeholder) => field({ placeholder })} />}
            {f.help && <TextField label={tr('Aide')} value={t.help} placeholder={f.help} onChange={(help) => field({ help })} />}
            {/* Les lignes vides restent : chaque choix se traduit à la même position. */}
            {HAS_OPTIONS.includes(f.type) && <TextArea label={tr('Options traduites, dans le même ordre')} value={t.options.join('\n')} help={f.options.join(' · ')} onChange={(v) => field({ options: v.split('\n') })} />}
          </fieldset>
        );
      })}
    </section>
  );
}

function Builder({ form }: { form: Form }) {
  const { d, setD, dirty, rev, saved, reload } = useDraft(form);
  const canEdit = useCan('ecriture');
  const save = useAction((f: Form) => api.put<Form>(`/api/forms/${f._id}`, f), 'forms', 'editor');
  const mail = useApi<{ configured: boolean }>('mail');
  const second = useSecondLang();
  const admin = useCan('admin');
  const test = useAction(() => api.post<{ to: string }>('/api/mail/test'));
  const fields = (list: FormField[]) => setD({ ...d, fields: list });
  const add = (type: FormField['type']) => fields([...d.fields, { id: newId(), name: '', type, label: TYPES[type], required: false, placeholder: '', help: '', options: HAS_OPTIONS.includes(type) ? [tr('Option 1'), tr('Option 2')] : [], half: false }]);
  const submit = (updatedAt = d.updatedAt) => {
    if (!canEdit || save.isPending) return;
    // Le nom technique est fixé au premier enregistrement : les réponses déjà reçues y restent liées.
    const taken = d.fields.map((f) => f.name).filter(Boolean);
    const named = d.fields.map((f) => { if (f.name) return f; const name = fieldKey(f.label, taken); taken.push(name); return { ...f, name }; });
    save.mutate({ ...d, fields: named, updatedAt }, { onSuccess: (f) => { saved(f, d); toast(tr('Formulaire enregistré')); }, onError: (e) => void saveFailed(e, submit, async () => reload(await api.get<Form>(`/api/forms/${form._id}`))) });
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
          {d.fields.map((f, i) => <FieldEditor key={f.id} f={f} onChange={(x) => fields(d.fields.map((y) => (y.id === x.id ? x : y)))} onMove={(by) => fields(moveItem(d.fields, i, by))} onRemove={() => fields(d.fields.filter((y) => y.id !== f.id))} />)}
          {!d.fields.length && <Empty>{tr('Ajoutez un premier champ.')}</Empty>}
          <h3>{tr('Ajouter un champ')}</h3>
          <div className="chips">{FORM_FIELD_TYPES.map((t) => <Button key={t} icon={<Plus size={14} />} onClick={() => add(t)}>{TYPES[t]}</Button>)}</div>
          {second && <FormTranslation form={d} lang={second} onChange={(translations) => setD({ ...d, translations })} />}
        </div>
        <div>
          <TextField label={tr('Nom du formulaire')} value={d.name} onChange={(name) => setD({ ...d, name })} />
          <TextField label={tr('Texte du bouton d\'envoi')} value={d.submitLabel} onChange={(submitLabel) => setD({ ...d, submitLabel })} />
          <TextArea label={tr('Message après l\'envoi')} value={d.successMessage} onChange={(successMessage) => setD({ ...d, successMessage })} />
          <Toggle label={tr('Captcha anti-robot')} checked={d.captcha ?? false} onChange={(captcha) => setD({ ...d, captcha })} />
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
  const remove = useAction((s: string) => api.del(`/api/submissions/${s}`), 'forms');
  const show = (v: unknown) => (Array.isArray(v) ? v.join(', ') : v === true ? tr('Oui') : v === false ? tr('Non') : String(v ?? ''));
  return (
    <>
      <PageHead title={tr('Réponses : {n}', { n: form.data?.name ?? '' })}><Link className="btn" to={`/formulaires/${id}`}>{tr('Modifier le formulaire')}</Link><Button icon={<Download size={15} />} onClick={() => download(`/api/forms/${id}/submissions.csv`)}>{tr('Exporter en CSV')}</Button></PageHead>
      <Loader query={form.data ? list : form}>
        {() => !list.data?.items.length ? <Empty>{tr('Aucune réponse pour l\'instant.')}</Empty> : (
          <>
            <div className="scroll"><table>
              <thead><tr><th>{tr('Reçue')}</th>{form.data!.fields.map((f) => <th key={f.id}>{f.label}</th>)}<th><span className="sr">{tr('Actions')}</span></th></tr></thead>
              <tbody>{list.data.items.map((s) => <tr key={s._id}><td>{fmtDate(s.createdAt)}</td>{form.data!.fields.map((f) => <td key={f.id} className="pre">{show(s.values[f.name])}</td>)}<td className="row-actions"><Button variant="ghost" icon={<Trash2 size={15} />} aria-label={tr('Supprimer la réponse')} onClick={async () => { if (await confirmAction({ title: tr('Supprimer cette réponse?'), text: tr('Elle sera supprimée définitivement.'), action: tr('Supprimer'), danger: true })) remove.mutate(s._id, { onError: showError }); }} /></td></tr>)}</tbody>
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
