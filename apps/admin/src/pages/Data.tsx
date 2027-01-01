import { useQueryClient } from '@tanstack/react-query';
import { Download, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { CONTENT_FIELD_TYPES, newId, type ContentType, type DataSource, type Entry, LANG_NAMES } from '@ologic/shared';
import { api, useAction, useApi, useCan } from '../api';
import { CodeEditor } from '../components/CodeEditor';
import { LinkInput } from '../components/LinkInput';
import { ImageInput } from '../components/MediaPicker';
import { RichText } from '../components/RichText';
import { Button, confirmAction, download, Empty, Field, Loader, Modal, NumberField, PageHead, SelectField, showError, TextArea, TextField, toast, Toggle } from '../ui';
import { fieldKey } from '../components/FormFields';
import { Pager } from './Forms';
import { useSecondLang } from '../components/Translations';
import { tr } from '../i18n';
import { discard, saveFailed, useUnsaved } from '../components/Unsaved';

type TypeField = ContentType['fields'][number];
const TYPES: Record<TypeField['type'], string> = { text: tr('Texte court'), textarea: tr('Texte long'), richtext: tr('Texte mis en forme'), number: tr('Nombre'), boolean: tr('Oui / Non'), date: tr('Date'), image: tr('Image'), link: tr('Lien'), select: tr('Liste de choix') };

/* ---------- Collections ---------- */
function TypeForm({ type, onClose }: { type: ContentType | null; onClose: () => void }) {
  const [name, setName] = useState(type?.name ?? '');
  const [fields, setFields] = useState<(TypeField & { id: string; saved: boolean; optionText: string })[]>((type?.fields ?? [{ key: '', label: tr('Nom'), type: 'text' as const, required: true, options: [] }]).map((f) => ({ ...f, id: newId(), saved: Boolean(f.key), optionText: f.options.join('\n') })));
  const save = useAction((body: object) => (type ? api.put(`/api/contentTypes/${type._id}`, body) : api.post('/api/contentTypes', body)), 'contentTypes', 'entries');
  const client = useQueryClient();
  const typed = JSON.stringify([name, fields.map((f) => [f.key, f.label, f.type, f.required, f.optionText])]);
  const [initial] = useState(typed);
  const dirty = typed !== initial;
  const close = () => void discard(dirty, onClose);
  const submit = (updatedAt = type?.updatedAt) => {
    if (save.isPending || !name.trim() || !fields.length) return;
    const taken = fields.map((f) => f.key).filter(Boolean);
    const clean = fields.map((f) => {
      const key = f.key || fieldKey(f.label, taken);
      if (!f.key) taken.push(key);
      return { key, label: f.label, type: f.type, required: f.required, options: f.optionText.split('\n').map((x) => x.trim()).filter(Boolean) };
    });
    save.mutate({ name, fields: clean, updatedAt }, { onSuccess: () => { toast(tr('Collection enregistrée')); onClose(); }, onError: (e) => void saveFailed(e, submit, () => { onClose(); return client.invalidateQueries({ queryKey: ['contentTypes'] }); }) });
  };
  useUnsaved(dirty, () => submit());
  const set = (id: string, patch: Partial<(typeof fields)[number]>) => setFields(fields.map((f) => (f.id === id ? { ...f, ...patch } : f)));
  return (
    <Modal wide title={type ? tr('Structure de « {name} »', { name: type.name }) : tr('Nouvelle collection')} onClose={close} footer={<><Button onClick={close}>{tr('Annuler')}</Button><Button variant="primary" busy={save.isPending} disabled={!name.trim() || !fields.length} onClick={() => submit()}>{tr('Enregistrer')}</Button></>}>
      <TextField label={tr('Nom de la collection')} placeholder={tr('Produits, Événements, Équipe…')} value={name} onChange={setName} />
      <h3>{tr('Champs')}</h3>
      {fields.map((f) => (
        <div key={f.id} className="type-row">
          <TextField label={tr('Libellé')} value={f.label} help={f.saved ? tr('Clé : {key}', { key: f.key }) : undefined} onChange={(label) => set(f.id, { label })} />
          <SelectField label={tr('Type')} value={f.type} options={CONTENT_FIELD_TYPES.map((t) => ({ value: t, label: TYPES[t] }))} onChange={(t) => set(f.id, { type: t as TypeField['type'] })} />
          <Toggle label={tr('Obligatoire')} checked={f.required} onChange={(required) => set(f.id, { required })} />
          <Button variant="ghost" icon={<Trash2 size={15} />} aria-label={tr('Retirer {label}', { label: f.label })} onClick={() => setFields(fields.filter((x) => x.id !== f.id))} />
          {f.type === 'select' && <TextArea label={tr('Choix, un par ligne')} value={f.optionText} onChange={(optionText) => set(f.id, { optionText })} />}
        </div>
      ))}
      <Button icon={<Plus size={15} />} onClick={() => setFields([...fields, { id: newId(), saved: false, key: '', label: '', type: 'text', required: false, options: [], optionText: '' }])}>{tr('Ajouter un champ')}</Button>
      {type && <p className="hint">{tr('Retirer un champ efface sa valeur d\'une entrée la prochaine fois que cette entrée est enregistrée.')}</p>}
    </Modal>
  );
}

export function Collections() {
  const types = useApi<ContentType[]>('contentTypes');
  const entries = useApi<Entry[]>('entries');
  const admin = useCan('admin');
  const [form, setForm] = useState<ContentType | 'new' | null>(null);
  const remove = useAction((id: string) => api.del(`/api/contentTypes/${id}`), 'contentTypes', 'entries');
  return (
    <>
      <PageHead title={tr('Collections')} intro={tr('Vos propres types de données, à afficher avec un bloc Liste de données ou à relier à d\'autres blocs.')}>{admin && <Button variant="primary" icon={<Plus size={16} />} onClick={() => setForm('new')}>{tr('Nouvelle collection')}</Button>}</PageHead>
      <Loader query={types}>
        {() => types.data!.length ? (
          <ul className="list">
            {types.data!.map((t) => {
              const count = entries.data?.filter((e) => e.typeId === t._id).length ?? 0;
              return (
                <li key={t._id}><span><Link to={`/collections/${t._id}`}>{t.name}</Link> <small>{count} {count > 1 ? tr('entrées') : tr('entrée')}</small></span>
                  {admin && <div className="row"><Button icon={<Pencil size={15} />} onClick={() => setForm(t)}>{tr('Structure')}</Button><Button variant="ghost" icon={<Download size={15} />} aria-label={tr('Exporter {name}', { name: t.name })} title={tr('Exporter')} onClick={() => download(`/api/export?scope=contentTypes&id=${t._id}&media=1`)} /><Button variant="ghost" icon={<Trash2 size={15} />} aria-label={tr('Supprimer {name}', { name: t.name })} onClick={async () => { if (await confirmAction({ title: tr('Supprimer « {name} »?', { name: t.name }), text: tr('La collection et ses entrées ({count}) seront supprimées définitivement.', { count }), action: tr('Supprimer'), danger: true })) remove.mutate(t._id, { onError: showError }); }} /></div>}
                </li>
              );
            })}
          </ul>
        ) : <Empty>{tr('Aucune collection. Créez-en une pour gérer des produits, des événements ou toute autre liste.')}</Empty>}
      </Loader>
      {form && <TypeForm type={form === 'new' ? null : form} onClose={() => setForm(null)} />}
    </>
  );
}

function EntryField({ f, value, onChange }: { f: TypeField; value: unknown; onChange: (v: unknown) => void }) {
  const label = f.required ? `${f.label} *` : f.label;
  const text = String(value ?? '');
  switch (f.type) {
    case 'text': return <TextField label={label} value={text} onChange={onChange} />;
    case 'textarea': return <TextArea label={label} value={text} onChange={onChange} />;
    case 'richtext': return <Field label={label}>{() => <RichText label={label} images value={text} onChange={onChange} />}</Field>;
    case 'number': return <TextField label={label} type="number" step="any" value={text} onChange={onChange} />;
    case 'boolean': return <Toggle label={label} checked={value === true} onChange={onChange} />;
    case 'date': return <TextField label={label} type="date" value={text} onChange={onChange} />;
    case 'image': return <ImageInput label={label} value={text} onChange={onChange} />;
    case 'link': return <LinkInput label={label} value={text} onChange={onChange} />;
    case 'select': return <SelectField label={label} value={text} options={[{ value: '', label: tr('Aucun') }, ...f.options.map((o) => ({ value: o, label: o }))]} onChange={onChange} />;
  }
}

function EntryForm({ type, entry, onClose }: { type: ContentType; entry: Entry | null; onClose: () => void }) {
  const [values, setValues] = useState<Record<string, unknown>>(entry?.values ?? {});
  const [published, setPublished] = useState(entry?.status !== 'draft');
  const second = useSecondLang();
  const [translations, setTranslations] = useState(entry?.translations);
  const texts = type.fields.filter((f) => ['text', 'textarea', 'richtext'].includes(f.type));
  const translate = (key: string, v: unknown) => setTranslations((x) => ({ ...x, [second!]: { ...x?.[second!], [key]: String(v) } }));
  const save = useAction((body: object) => (entry ? api.put(`/api/entries/${entry._id}`, body) : api.post('/api/entries', body)), 'entries', 'editor');
  const client = useQueryClient();
  const typed = JSON.stringify([values, published, translations]);
  const [initial] = useState(typed);
  const dirty = typed !== initial;
  const close = () => void discard(dirty, onClose);
  const submit = (updatedAt = entry?.updatedAt) => {
    if (save.isPending) return;
    save.mutate({ typeId: type._id, values, translations, status: published ? 'published' : 'draft', updatedAt }, { onSuccess: () => { toast(tr('Entrée enregistrée')); onClose(); }, onError: (e) => void saveFailed(e, submit, () => { onClose(); return client.invalidateQueries({ queryKey: ['entries'] }); }) });
  };
  useUnsaved(dirty, () => submit());
  return (
    <Modal wide title={entry ? tr('Modifier l\'entrée') : tr('Ajouter à « {name} »', { name: type.name })} onClose={close} footer={<><Button onClick={close}>{tr('Annuler')}</Button><Button variant="primary" busy={save.isPending} onClick={() => submit()}>{tr('Enregistrer')}</Button></>}>
      {type.fields.map((f) => <EntryField key={f.key} f={f} value={values[f.key]} onChange={(v) => setValues((x) => ({ ...x, [f.key]: v }))} />)}
      {second && texts.length > 0 && (
        <>
          <h3>{tr('Version : {lang}', { lang: LANG_NAMES[second] })}</h3>
          {texts.map((f) => <EntryField key={f.key} f={{ ...f, required: false }} value={translations?.[second]?.[f.key]} onChange={(v) => translate(f.key, v)} />)}
        </>
      )}
      <Toggle label={tr('Visible sur le site')} checked={published} onChange={setPublished} />
    </Modal>
  );
}

export function Entries() {
  const { id } = useParams();
  const type = useApi<ContentType>(`contentTypes/${id}`);
  const entries = useApi<Entry[]>('entries');
  const canEdit = useCan('web');
  const [form, setForm] = useState<Entry | 'new' | null>(null);
  const remove = useAction((e: string) => api.del(`/api/entries/${e}`), 'entries', 'editor');
  const list = entries.data?.filter((e) => e.typeId === id) ?? [];
  const columns = type.data?.fields.filter((f) => f.type !== 'richtext').slice(0, 5) ?? [];
  const cell = (f: TypeField, v: unknown) => (f.type === 'image' && v ? <img className="cell-img" src={String(v)} alt="" /> : f.type === 'boolean' ? (v ? tr('Oui') : tr('Non')) : String(v ?? ''));
  return (
    <>
      <PageHead title={type.data?.name ?? tr('Collection')}>{canEdit && type.data && <Button variant="primary" icon={<Plus size={16} />} onClick={() => setForm('new')}>{tr('Ajouter une entrée')}</Button>}</PageHead>
      <Loader query={type.data ? entries : type}>
        {() => list.length ? (
          <div className="scroll"><table>
            <thead><tr>{columns.map((f) => <th key={f.key}>{f.label}</th>)}<th>{tr('État')}</th><th><span className="sr">{tr('Actions')}</span></th></tr></thead>
            <tbody>{list.map((e) => <tr key={e._id}>{columns.map((f) => <td key={f.key}>{cell(f, e.values[f.key])}</td>)}<td>{e.status === 'published' ? <span className="tag tag-ok">{tr('Visible')}</span> : <span className="tag">{tr('Cachée')}</span>}</td><td className="row-actions">{canEdit && <><Button variant="ghost" icon={<Pencil size={15} />} aria-label={tr('Modifier l\'entrée')} onClick={() => setForm(e)} /><Button variant="ghost" icon={<Trash2 size={15} />} aria-label={tr('Supprimer l\'entrée')} onClick={async () => { if (await confirmAction({ title: tr('Supprimer cette entrée?'), text: tr('Elle sera supprimée définitivement.'), action: tr('Supprimer'), danger: true })) remove.mutate(e._id, { onError: showError }); }} /></>}</td></tr>)}</tbody>
          </table></div>
        ) : <Empty>{tr('Aucune entrée dans cette collection.')}</Empty>}
      </Loader>
      {form && type.data && <EntryForm type={type.data} entry={form === 'new' ? null : form} onClose={() => setForm(null)} />}
    </>
  );
}

/* ---------- API externes ---------- */
interface TestResult { count: number; sample: unknown[]; fields: string[] }
function SourceForm({ source, onClose }: { source: DataSource | null; onClose: () => void }) {
  const [d, setD] = useState<Omit<DataSource, '_id' | 'createdAt' | 'updatedAt'>>(source ?? { name: '', url: '', headers: [], itemsPath: '', cacheSeconds: 300 });
  const save = useAction((body: object) => (source ? api.put(`/api/dataSources/${source._id}`, body) : api.post('/api/dataSources', body)), 'dataSources', 'data', 'editor');
  const test = useAction((body: object) => api.post<TestResult>('/api/data/test', body));
  const client = useQueryClient();
  const [initial] = useState(() => JSON.stringify(d));
  const dirty = JSON.stringify(d) !== initial;
  const close = () => void discard(dirty, onClose);
  const submit = (updatedAt = source?.updatedAt) => {
    if (save.isPending || !d.name.trim() || !d.url) return;
    save.mutate({ ...d, updatedAt }, { onSuccess: () => { toast(tr('Source enregistrée')); onClose(); }, onError: (e) => void saveFailed(e, submit, () => { onClose(); return client.invalidateQueries({ queryKey: ['dataSources'] }); }) });
  };
  useUnsaved(dirty, () => submit());
  const header = (i: number, patch: Partial<DataSource['headers'][number]>) => setD({ ...d, headers: d.headers.map((h, n) => (n === i ? { ...h, ...patch } : h)) });
  return (
    <Modal wide title={source ? tr('Modifier « {name} »', { name: source.name }) : tr('Nouvelle source d\'API')} onClose={close} footer={<><Button busy={test.isPending} disabled={!d.url} onClick={() => test.mutate({ ...d, name: d.name || tr('Essai'), _id: source?._id })}>{tr('Essayer')}</Button><Button variant="primary" busy={save.isPending} disabled={!d.name.trim() || !d.url} onClick={() => submit()}>{tr('Enregistrer')}</Button></>}>
      <TextField label={tr('Nom')} value={d.name} onChange={(name) => setD({ ...d, name })} />
      <TextField label={tr('Adresse (GET, réponse JSON)')} type="url" placeholder="https://api.exemple.com/produits" value={d.url} onChange={(url) => setD({ ...d, url })} />
      <div className="two">
        <TextField label={tr('Chemin de la liste')} placeholder="data.items" help={tr('Vide si la réponse est directement une liste.')} value={d.itemsPath} onChange={(itemsPath) => setD({ ...d, itemsPath })} />
        <NumberField label={tr('Garder en mémoire (secondes)')} min={0} max={86400} value={d.cacheSeconds} onChange={(cacheSeconds) => setD({ ...d, cacheSeconds })} />
      </div>
      <h3>{tr('En-têtes')}</h3>
      {d.headers.map((h, i) => (
        <div key={i} className="type-row">
          <TextField label={tr('Nom')} placeholder="Authorization" value={h.name} onChange={(name) => header(i, { name })} />
          <TextField label={tr('Valeur')} type="password" autoComplete="off" placeholder={source?.headers.some((x) => x.name === h.name) ? tr('Inchangée') : ''} value={h.value} onChange={(value) => header(i, { value })} />
          <Button variant="ghost" icon={<Trash2 size={15} />} aria-label={tr('Retirer l\'en-tête {name}', { name: h.name })} onClick={() => setD({ ...d, headers: d.headers.filter((_, n) => n !== i) })} />
        </div>
      ))}
      <Button icon={<Plus size={15} />} onClick={() => setD({ ...d, headers: [...d.headers, { name: '', value: '' }] })}>{tr('Ajouter un en-tête')}</Button>
      <p className="hint">{tr('Les valeurs restent sur le serveur : elles ne sont ni réaffichées ni exportées.')}</p>
      {test.error && <p className="error" role="alert">{test.error.message}</p>}
      {test.data && <><h3>{test.data.count} {test.data.count > 1 ? tr('éléments reçus') : tr('élément reçu')}</h3><p className="hint">{tr('Champs :')} {test.data.fields.join(', ')}</p><pre className="sample">{JSON.stringify(test.data.sample, null, 2)}</pre></>}
    </Modal>
  );
}

export function Sources() {
  const sources = useApi<DataSource[]>('dataSources');
  const admin = useCan('admin');
  const [form, setForm] = useState<DataSource | 'new' | null>(null);
  const remove = useAction((id: string) => api.del(`/api/dataSources/${id}`), 'dataSources', 'editor');
  return (
    <>
      <PageHead title={tr('API externes')} intro={tr('Le serveur interroge l\'API; les visiteurs n\'y accèdent jamais directement.')}>{admin && <Button variant="primary" icon={<Plus size={16} />} onClick={() => setForm('new')}>{tr('Nouvelle source')}</Button>}</PageHead>
      <Loader query={sources}>
        {() => sources.data!.length ? <ul className="list">{sources.data!.map((s) => <li key={s._id}><span>{s.name} <small>{s.url}</small></span>{admin && <div className="row"><Button icon={<Pencil size={15} />} onClick={() => setForm(s)}>{tr('Modifier')}</Button><Button variant="ghost" icon={<Trash2 size={15} />} aria-label={tr('Supprimer {name}', { name: s.name })} onClick={async () => { if (await confirmAction({ title: tr('Supprimer « {name} »?', { name: s.name }), text: tr('Les blocs reliés à cette source deviendront vides.'), action: tr('Supprimer'), danger: true })) remove.mutate(s._id, { onError: showError }); }} /></div>}</li>)}</ul> : <Empty>{tr('Aucune source d\'API.')}</Empty>}
      </Loader>
      {form && <SourceForm source={form === 'new' ? null : form} onClose={() => setForm(null)} />}
    </>
  );
}

/* ---------- Navigateur de données ---------- */
interface DbCollection { name: string; count: number; readOnly: string | null; managed: boolean }
interface DbPage { total: number; pageSize: number; docs: Record<string, unknown>[] }
export function Browser() {
  const { name } = useParams();
  const navigate = useNavigate();
  const collections = useApi<DbCollection[]>('db');
  const [filter, setFilter] = useState('');
  const [applied, setApplied] = useState('');
  const [page, setPage] = useState(1);
  const [doc, setDoc] = useState<{ id: string | null; text: string; initial: string } | null>(null);
  const [newName, setNewName] = useState<string | null>(null);
  const known = collections.data?.find((c) => c.name === name);
  const docs = useApi<DbPage>(`db/${name}?page=${page}&filter=${encodeURIComponent(applied)}`, Boolean(known));
  if (page > 1 && docs.data?.docs.length === 0) setPage(page - 1);
  const write = useAction(({ method, id, text }: { method: 'post' | 'put' | 'del'; id?: string; text?: string }) => {
    const url = `/api/db/${name}${id ? `?id=${encodeURIComponent(id)}` : ''}`;
    return method === 'del' ? api.del(url) : api[method](url, { doc: text });
  }, 'db', 'pages', 'posts', 'categories', 'menus', 'forms', 'polls', 'themes', 'settings', 'entries', 'contentTypes', 'dataSources', 'templates', 'blockTemplates', 'editor');
  const go = (n: string) => { setPage(1); setFilter(''); setApplied(''); navigate(`/base/${n}`); };
  const done = (message: string) => ({ onSuccess: () => { toast(message); setDoc(null); }, onError: showError });
  const readOnly = known?.readOnly ?? null;
  const open = (id: string | null, text: string) => setDoc({ id, text, initial: text });
  const changed = !readOnly && doc !== null && doc.text !== doc.initial;
  const submit = () => {
    if (doc && !readOnly && !write.isPending) write.mutate(doc.id ? { method: 'put', id: doc.id, text: doc.text } : { method: 'post', text: doc.text }, done(tr('Document enregistré')));
  };
  useUnsaved(changed, submit);
  const closeDoc = () => void discard(changed, () => setDoc(null));
  return (
    <>
      <PageHead title={tr('Base de données')} intro={tr('Accès direct aux documents. Une erreur ici peut casser le site : faites d\'abord une sauvegarde.')} />
      <div className="browser">
        <nav className="panel" aria-label={tr('Collections')}>
          <Loader query={collections}>{() => <ul>{collections.data!.map((c) => <li key={c.name}><button type="button" aria-current={c.name === name || undefined} onClick={() => go(c.name)}>{c.name}<small>{c.count}</small></button></li>)}</ul>}</Loader>
          <Button icon={<Plus size={14} />} onClick={() => setNewName('')}>{tr('Nouvelle collection')}</Button>
        </nav>
        <div>
          {!name || (!known && collections.data) ? <Empty>{name ? tr('Cette collection est vide. Ajoutez un premier document pour la créer.') : tr('Choisissez une collection.')}{name && <Button onClick={() => open(null, '{\n  \n}')}>{tr('Ajouter un document')}</Button>}</Empty> : (
            <>
              <form className="row" onSubmit={(e) => { e.preventDefault(); setPage(1); setApplied(filter); }}>
                <input aria-label={tr('Filtre')} placeholder={tr('Filtre, ex. : {"slug":"accueil"}')} value={filter} onChange={(e) => setFilter(e.target.value)} />
                <Button type="submit">{tr('Filtrer')}</Button>
                {!readOnly && name !== 'settings' && <Button icon={<Plus size={15} />} onClick={() => open(null, '{\n  \n}')}>{tr('Ajouter')}</Button>}
              </form>
              {readOnly && <p className="hint">{tr('Lecture seule.')} {readOnly}.</p>}
              <Loader query={docs}>
                {() => docs.data!.docs.length ? (
                  <>
                    <ul className="docs">{docs.data!.docs.map((d) => <li key={JSON.stringify(d._id)}><button type="button" onClick={() => open(JSON.stringify(d._id), JSON.stringify(d, null, 2))}><code>{typeof d._id === 'string' ? d._id : JSON.stringify(d._id)}</code><span>{JSON.stringify(d).slice(0, 220)}</span></button></li>)}</ul>
                    <Pager page={page} total={docs.data!.total} size={docs.data!.pageSize} onChange={setPage} />
                  </>
                ) : <Empty>{tr('Aucun document.')}</Empty>}
              </Loader>
            </>
          )}
        </div>
      </div>
      {newName !== null && <Modal title={tr('Nouvelle collection')} onClose={() => setNewName(null)} footer={<Button variant="primary" disabled={!/^[A-Za-z][\w.-]*$/.test(newName)} onClick={() => { go(newName); setNewName(null); }}>{tr('Continuer')}</Button>}><TextField label={tr('Nom')} value={newName} help={tr('Lettres, chiffres, point, tiret et _. La collection est créée avec son premier document.')} onChange={setNewName} /></Modal>}
      {doc && (
        <Modal wide title={doc.id ? tr('Document') : tr('Nouveau document')} onClose={closeDoc} footer={!readOnly && (
          <>
            {doc.id && name !== 'settings' && <Button variant="danger" onClick={async () => { if (await confirmAction({ title: tr('Supprimer ce document?'), text: tr('Le document {id} de « {name} » sera supprimé définitivement.', { id: doc.id ?? '', name: name ?? '' }), action: tr('Supprimer'), danger: true })) write.mutate({ method: 'del', id: doc.id! }, done(tr('Document supprimé'))); }}>{tr('Supprimer')}</Button>}
            <Button variant="primary" busy={write.isPending} onClick={submit}>{tr('Enregistrer')}</Button>
          </>
        )}>
          {known?.managed && <p className="hint">{tr('Collection du système : le document est validé avant l\'enregistrement.')}</p>}
          <CodeEditor label={tr('Document JSON')} language="json" height="55vh" readOnly={Boolean(readOnly)} value={doc.text} onChange={(text) => setDoc((d) => d && { ...d, text })} />
        </Modal>
      )}
    </>
  );
}
