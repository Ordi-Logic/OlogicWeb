import { Copy, Download, ExternalLink, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { slugify, type Page, type Settings, type Template } from '@ologic/shared';
import { api, useAction, useApi, useCan, type PageSummary } from '../api';
import { Button, confirmAction, download, Field, fmtDate, Loader, Modal, PageHead, showError, TextField, toast } from '../ui';

/** Croquis d'un modèle, dessiné d'après sa vraie grille. */
export function TemplateThumb({ t }: { t: Template }) {
  return (
    <span className="tpl-thumb" aria-hidden="true">
      {t.content.layout.sections.slice(0, 4).map((s) => (
        <span key={s.id} className="tpl-section">
          {s.blocks.map((b) => <i key={b.id} data-type={b.type} style={{ gridColumn: `${b.layout.desktop.col}/span ${b.layout.desktop.span}`, gridRow: `${b.layout.desktop.row}/span ${b.layout.desktop.rowSpan}` }} />)}
        </span>
      ))}
    </span>
  );
}

function NewPage({ onClose }: { onClose: () => void }) {
  const builtin = useApi<Template[]>('templates/builtin');
  const custom = useApi<Template[]>('templates');
  const navigate = useNavigate();
  const [title, setTitle] = useState('');
  const [slug, setSlug] = useState<string | null>(null);
  const [templateId, setTemplate] = useState('modele-vierge');
  const create = useAction(() => api.post<Page>('/api/pages', { title, slug: slug ?? '', templateId }), 'pages');
  const go = () => create.mutate(undefined, { onSuccess: (p) => navigate(`/pages/${p._id}`), onError: showError });
  return (
    <Modal title="Nouvelle page" wide onClose={onClose} footer={<><Button onClick={onClose}>Annuler</Button><Button variant="primary" busy={create.isPending} disabled={!title.trim()} onClick={go}>Créer la page</Button></>}>
      <div className="two">
        <TextField label="Titre" autoFocus value={title} onChange={setTitle} />
        <Field label="Adresse">{(id) => <div className="row"><span className="prefix">/</span><input id={id} value={slug ?? slugify(title)} onChange={(e) => setSlug(e.target.value)} /></div>}</Field>
      </div>
      <h3>Modèle</h3>
      <div className="tpl-grid" role="radiogroup" aria-label="Modèle">
        {[...(builtin.data ?? []), ...(custom.data ?? [])].map((t) => (
          <button key={t._id} type="button" role="radio" aria-checked={templateId === t._id} onClick={() => setTemplate(t._id)}><TemplateThumb t={t} /><strong>{t.name}</strong><small>{t.description}</small></button>
        ))}
      </div>
    </Modal>
  );
}

export function Pages() {
  const pages = useApi<PageSummary[]>('pages');
  const settings = useApi<Settings>('settings');
  const canEdit = useCan('ecriture');
  const [creating, setCreating] = useState(false);
  const remove = useAction((id: string) => api.del(`/api/pages/${id}`), 'pages');
  const copy = useAction((p: PageSummary) => api.post('/api/pages', { title: `${p.title} (copie)`, copyOf: p._id }), 'pages');
  const status = (p: PageSummary) => (!p.published ? <span className="tag">Brouillon</span> : p.pending ? <span className="tag tag-warn">Modifications à publier</span> : <span className="tag tag-ok">Publiée</span>);
  return (
    <>
      <PageHead title="Pages">{canEdit && <Button variant="primary" icon={<Plus size={16} />} onClick={() => setCreating(true)}>Nouvelle page</Button>}</PageHead>
      <Loader query={pages}>
        {() => (
          <>
            <table>
              <thead><tr><th>Titre</th><th>Adresse</th><th>État</th><th>Modifiée</th><th><span className="sr">Actions</span></th></tr></thead>
              <tbody>
                {pages.data!.filter((p) => p.kind === 'page').map((p) => {
                  const home = settings.data?.homePageId === p._id;
                  return (
                    <tr key={p._id}>
                      <td><Link to={`/pages/${p._id}`}>{p.title}</Link>{home && <span className="tag">Accueil</span>}{p.restricted && <span className="tag">Réservée</span>}</td>
                      <td><code>{home ? '/' : `/${p.slug}`}</code></td>
                      <td>{status(p)}</td>
                      <td>{fmtDate(p.updatedAt)}<small> {p.updatedBy}</small></td>
                      <td className="row-actions">
                        {p.published && <a className="btn btn-ghost btn-icon" href={home ? '/' : `/${p.slug}`} target="_blank" rel="noreferrer" title="Voir la page" aria-label={`Voir ${p.title}`}><ExternalLink size={16} /></a>}
                        {canEdit && (
                          <>
                            <Button variant="ghost" icon={<Copy size={16} />} title="Dupliquer" aria-label={`Dupliquer ${p.title}`} onClick={() => copy.mutate(p, { onSuccess: () => toast('Page dupliquée'), onError: showError })} />
                            <Button variant="ghost" icon={<Download size={16} />} title="Exporter" aria-label={`Exporter ${p.title}`} onClick={() => download(`/api/export?scope=pages&id=${p._id}&media=1`)} />
                            <Button variant="ghost" icon={<Trash2 size={16} />} title="Supprimer" aria-label={`Supprimer ${p.title}`} onClick={async () => { if (await confirmAction({ title: `Supprimer « ${p.title} »?`, text: 'La page et ses versions iront dans la corbeille, d’où vous pourrez la restaurer pendant 30 jours.', action: 'Supprimer', danger: true })) remove.mutate(p._id, { onError: showError }); }} />
                          </>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <h2>Zones communes</h2>
            <ul className="list">{pages.data!.filter((p) => p.kind !== 'page').sort((a) => (a.kind === 'header' ? -1 : 1)).map((p) => <li key={p._id}><span>{p.title} {status(p)}</span><Link className="btn" to={`/pages/${p._id}`}><Pencil size={15} />{canEdit ? 'Modifier' : 'Ouvrir'}</Link></li>)}</ul>
          </>
        )}
      </Loader>
      {creating && <NewPage onClose={() => setCreating(false)} />}
    </>
  );
}

export function Templates() {
  const builtin = useApi<Template[]>('templates/builtin');
  const custom = useApi<Template[]>('templates');
  const canEdit = useCan('ecriture');
  const remove = useAction((id: string) => api.del(`/api/templates/${id}`), 'templates');
  const card = (t: Template, own: boolean) => (
    <div key={t._id} className="tpl-card"><TemplateThumb t={t} /><strong>{t.name}</strong><small>{t.description}</small>
      {own && canEdit && <div className="row"><Button icon={<Download size={15} />} onClick={() => download(`/api/export?scope=templates&id=${t._id}&media=1`)}>Exporter</Button><Button variant="ghost" icon={<Trash2 size={15} />} aria-label={`Supprimer ${t.name}`} onClick={async () => { if (await confirmAction({ title: `Supprimer le modèle « ${t.name} »?`, text: 'Les pages déjà créées avec ce modèle ne changent pas.', action: 'Supprimer', danger: true })) remove.mutate(t._id, { onError: showError }); }} /></div>}
    </div>
  );
  return (
    <>
      <PageHead title="Modèles de page" intro="Pour créer un modèle, ouvrez une page dans l'éditeur, puis choisissez « Enregistrer comme modèle »." />
      {Boolean(custom.data?.length) && <><h2>Vos modèles</h2><div className="tpl-grid">{custom.data!.map((t) => card(t, true))}</div></>}
      <h2>Modèles fournis</h2>
      <Loader query={builtin}>{() => <div className="tpl-grid">{builtin.data!.map((t) => card(t, false))}</div>}</Loader>
    </>
  );
}
