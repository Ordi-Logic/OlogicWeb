import { ArrowDown, ArrowUp, Download, Inbox, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { FORM_FIELD_TYPES, newId, slugify, type Form, type FormField } from '@ologic/shared';
import { api, useAction, useApi, useCan } from '../api';
import { Button, confirmAction, download, Empty, fmtDate, Loader, moveItem, PageHead, SelectField, showError, TextArea, TextField, toast, Toggle } from '../ui';

const TYPES: Record<(typeof FORM_FIELD_TYPES)[number], string> = { text: 'Texte court', email: 'Courriel', tel: 'Téléphone', textarea: 'Texte long', select: 'Liste déroulante', radio: 'Choix unique', checkbox: 'Case à cocher', checkboxes: 'Choix multiples', date: 'Date', number: 'Nombre' };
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
  const create = useAction(() => api.post<Form>('/api/forms', { name: 'Nouveau formulaire' }), 'forms', 'editor');
  const remove = useAction((id: string) => api.del(`/api/forms/${id}`), 'forms', 'editor');
  return (
    <>
      <PageHead title="Formulaires">{canEdit && <Button variant="primary" icon={<Plus size={16} />} busy={create.isPending} onClick={() => create.mutate(undefined, { onSuccess: (f) => navigate(`/formulaires/${f._id}`), onError: showError })}>Nouveau formulaire</Button>}</PageHead>
      <Loader query={forms}>
        {() => forms.data!.length ? (
          <ul className="list">
            {forms.data!.map((f) => (
              <li key={f._id}><span><Link to={`/formulaires/${f._id}`}>{f.name}</Link> <small>{f.fields.length} champs</small></span>
                {canEdit && <div className="row"><Link className="btn" to={`/formulaires/${f._id}/reponses`}><Inbox size={15} />Réponses</Link><Button variant="ghost" icon={<Trash2 size={16} />} aria-label={`Supprimer ${f.name}`} onClick={async () => { if (await confirmAction({ title: `Supprimer « ${f.name} »?`, text: 'Le formulaire et toutes ses réponses seront supprimés définitivement.', action: 'Supprimer', danger: true })) remove.mutate(f._id, { onError: showError }); }} /></div>}
              </li>
            ))}
          </ul>
        ) : <Empty>Aucun formulaire.</Empty>}
      </Loader>
    </>
  );
}

function FieldEditor({ f, onChange, onMove, onRemove }: { f: FormField; onChange: (f: FormField) => void; onMove: (by: number) => void; onRemove: () => void }) {
  // Texte brut pendant la saisie : une ligne vide en cours de frappe ne doit pas disparaître.
  const [options, setOptions] = useState(f.options.join('\n'));
  return (
    <fieldset className="item">
      <legend>{f.label || 'Nouveau champ'}</legend>
      <div className="two">
        <TextField label="Libellé" value={f.label} onChange={(label) => onChange({ ...f, label })} />
        <SelectField label="Type" value={f.type} options={FORM_FIELD_TYPES.map((t) => ({ value: t, label: TYPES[t] }))} onChange={(type) => onChange({ ...f, type: type as FormField['type'] })} />
        {!['radio', 'checkbox', 'checkboxes', 'date'].includes(f.type) && <TextField label="Texte indicatif" value={f.placeholder} onChange={(placeholder) => onChange({ ...f, placeholder })} />}
        <TextField label="Aide sous le champ" value={f.help} onChange={(help) => onChange({ ...f, help })} />
      </div>
      {HAS_OPTIONS.includes(f.type) && <TextArea label="Options, une par ligne" value={options} onChange={(v) => { setOptions(v); onChange({ ...f, options: v.split('\n').map((x) => x.trim()).filter(Boolean) }); }} />}
      <div className="row spread">
        <div className="row"><Toggle label="Obligatoire" checked={f.required} onChange={(required) => onChange({ ...f, required })} /><Toggle label="Demi-largeur" checked={f.half} onChange={(half) => onChange({ ...f, half })} /></div>
        <div className="row"><Button variant="ghost" icon={<ArrowUp size={15} />} aria-label={`Monter ${f.label}`} onClick={() => onMove(-1)} /><Button variant="ghost" icon={<ArrowDown size={15} />} aria-label={`Descendre ${f.label}`} onClick={() => onMove(1)} /><Button variant="ghost" icon={<Trash2 size={15} />} aria-label={`Retirer ${f.label}`} onClick={onRemove} /></div>
      </div>
    </fieldset>
  );
}

function Builder({ form }: { form: Form }) {
  const [d, setD] = useState(form);
  const canEdit = useCan('ecriture');
  const save = useAction((f: Form) => api.put<Form>(`/api/forms/${f._id}`, f), 'forms', 'editor');
  const mail = useApi<{ configured: boolean }>('mail');
  const admin = useCan('admin');
  const test = useAction(() => api.post<{ to: string }>('/api/mail/test'));
  const fields = (list: FormField[]) => setD({ ...d, fields: list });
  const add = (type: FormField['type']) => fields([...d.fields, { id: newId(), name: '', type, label: TYPES[type], required: false, placeholder: '', help: '', options: HAS_OPTIONS.includes(type) ? ['Option 1', 'Option 2'] : [], half: false }]);
  const submit = () => {
    // Le nom technique est fixé au premier enregistrement : les réponses déjà reçues y restent liées.
    const taken = d.fields.map((f) => f.name).filter(Boolean);
    const named = d.fields.map((f) => { if (f.name) return f; const name = fieldKey(f.label, taken); taken.push(name); return { ...f, name }; });
    save.mutate({ ...d, fields: named }, { onSuccess: (f) => { setD(f); toast('Formulaire enregistré'); }, onError: showError });
  };
  return (
    <>
      <PageHead title={d.name || 'Formulaire'}>
        {canEdit && <Link className="btn" to="reponses"><Inbox size={15} />Réponses</Link>}
        {canEdit && <Button icon={<Download size={15} />} onClick={() => download(`/api/export?scope=forms&id=${d._id}`)}>Exporter</Button>}
        {canEdit && <Button variant="primary" busy={save.isPending} onClick={submit}>Enregistrer</Button>}
      </PageHead>
      <fieldset className="plain split" disabled={!canEdit}>
        <div>
          {d.fields.map((f, i) => <FieldEditor key={f.id} f={f} onChange={(x) => fields(d.fields.map((y) => (y.id === x.id ? x : y)))} onMove={(by) => fields(moveItem(d.fields, i, by))} onRemove={() => fields(d.fields.filter((y) => y.id !== f.id))} />)}
          {!d.fields.length && <Empty>Ajoutez un premier champ.</Empty>}
          <h3>Ajouter un champ</h3>
          <div className="chips">{FORM_FIELD_TYPES.map((t) => <Button key={t} icon={<Plus size={14} />} onClick={() => add(t)}>{TYPES[t]}</Button>)}</div>
        </div>
        <div>
          <TextField label="Nom du formulaire" value={d.name} onChange={(name) => setD({ ...d, name })} />
          <TextField label="Texte du bouton d'envoi" value={d.submitLabel} onChange={(submitLabel) => setD({ ...d, submitLabel })} />
          <TextArea label="Message après l'envoi" value={d.successMessage} onChange={(successMessage) => setD({ ...d, successMessage })} />
          <TextField label="Avertir par courriel" type="email" value={d.notifyEmail ?? ''} help={mail.data?.configured === false ? "L'envoi de courriels n'est pas configuré sur le serveur (SMTP_URL et MAIL_FROM)." : 'Adresse qui reçoit chaque réponse. Laissez vide pour ne rien envoyer.'} onChange={(notifyEmail) => setD({ ...d, notifyEmail })} />
          {admin && mail.data?.configured && <Button busy={test.isPending} onClick={() => test.mutate(undefined, { onSuccess: (r) => toast(`Courriel d’essai envoyé à ${r.to}`), onError: showError })}>Envoyer un essai à mon adresse</Button>}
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
  const show = (v: unknown) => (Array.isArray(v) ? v.join(', ') : v === true ? 'Oui' : v === false ? 'Non' : String(v ?? ''));
  return (
    <>
      <PageHead title={`Réponses : ${form.data?.name ?? ''}`}><Link className="btn" to={`/formulaires/${id}`}>Modifier le formulaire</Link><Button icon={<Download size={15} />} onClick={() => download(`/api/forms/${id}/submissions.csv`)}>Exporter en CSV</Button></PageHead>
      <Loader query={form.data ? list : form}>
        {() => !list.data?.items.length ? <Empty>Aucune réponse pour l'instant.</Empty> : (
          <>
            <div className="scroll"><table>
              <thead><tr><th>Reçue</th>{form.data!.fields.map((f) => <th key={f.id}>{f.label}</th>)}<th><span className="sr">Actions</span></th></tr></thead>
              <tbody>{list.data.items.map((s) => <tr key={s._id}><td>{fmtDate(s.createdAt)}</td>{form.data!.fields.map((f) => <td key={f.id} className="pre">{show(s.values[f.name])}</td>)}<td className="row-actions"><Button variant="ghost" icon={<Trash2 size={15} />} aria-label="Supprimer la réponse" onClick={async () => { if (await confirmAction({ title: 'Supprimer cette réponse?', text: 'Elle sera supprimée définitivement.', action: 'Supprimer', danger: true })) remove.mutate(s._id, { onError: showError }); }} /></td></tr>)}</tbody>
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
  return <nav className="row pager" aria-label="Pagination"><Button disabled={page <= 1} onClick={() => onChange(page - 1)}>Précédent</Button><span>Page {page} sur {pages} ({total} éléments)</span><Button disabled={page >= pages} onClick={() => onChange(page + 1)}>Suivant</Button></nav>;
}
