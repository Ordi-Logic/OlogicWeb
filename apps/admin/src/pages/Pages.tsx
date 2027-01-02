import { Copy, Download, ExternalLink, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { childrenOf, slugify, ZONE_KINDS, type Page, type Settings, type Template, type ZoneKind } from '@ologic/shared';
import { api, useAction, useApi, useCan, type PageSummary } from '../api';
import { Button, confirmAction, download, Field, fmtDate, Loader, matches, Modal, PageHead, showError, TextField, toast } from '../ui';
import { OtherVersion, useSecondLang } from '../components/Translations';
import { useFormDialog } from '../components/Unsaved';
import { tr, trx } from '../i18n';

/** Croquis d'un modèle, dessiné d'après sa vraie grille. */
export function TemplateThumb({ t }: { t: Template }) {
  return (
    <span className="tpl-thumb" aria-hidden="true">
      {t.content.layout.sections.slice(0, 4).map((s) => (
        <span key={s.id} className="tpl-section">
          {childrenOf(s.blocks).map((b) => <i key={b.id} data-type={b.type} style={{ gridColumn: `${b.layout.desktop.col}/span ${b.layout.desktop.span}`, gridRow: `${b.layout.desktop.row}/span ${b.layout.desktop.rowSpan}` }} />)}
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
  const go = () => {
    if (!create.isPending && title.trim()) create.mutate(undefined, { onSuccess: (p) => { forget(); void navigate(`/pages/${p._id}`); }, onError: showError });
  };
  const { close, forget } = useFormDialog([title, slug, templateId], onClose, go);
  return (
    <Modal title={tr('Nouvelle page')} wide onClose={close} footer={<><Button onClick={close}>{tr('Annuler')}</Button><Button variant="primary" busy={create.isPending} disabled={!title.trim()} onClick={go}>{tr('Créer la page')}</Button></>}>
      <div className="two">
        <TextField label={tr('Titre')} autoFocus value={title} onChange={setTitle} />
        <Field label={tr('Adresse')}>{(id) => <div className="row"><span className="prefix">/</span><input id={id} value={slug ?? slugify(title)} onChange={(e) => setSlug(e.target.value)} /></div>}</Field>
      </div>
      <p className="hint">{tr('L’adresse est la fin de l’adresse web de la page. Elle est créée à partir du titre.')}</p>
      <h3>{tr('Modèle')}</h3>
      <div className="tpl-grid" role="radiogroup" aria-label={tr('Modèle')}>
        {[...(builtin.data ?? []), ...(custom.data ?? [])].map((t) => (
          <button key={t._id} type="button" role="radio" aria-checked={templateId === t._id} onClick={() => setTemplate(t._id)}><TemplateThumb t={t} /><strong>{trx(t.name)}</strong><small>{trx(t.description)}</small></button>
        ))}
      </div>
    </Modal>
  );
}

export function Pages() {
  const pages = useApi<PageSummary[]>('pages');
  const settings = useApi<Settings>('settings');
  const canEdit = useCan('web');
  const second = useSecondLang();
  const [creating, setCreating] = useState(false);
  const [query, setQuery] = useState('');
  const listed = pages.data?.filter((p) => p.kind === 'page' && !p.translationOf) ?? [];
  const found = listed.filter((p) => matches(query, p.title, p.slug));
  const remove = useAction((id: string) => api.del(`/api/pages/${id}`), 'pages');
  const copy = useAction((p: PageSummary) => api.post('/api/pages', { title: tr('{title} (copie)', { title: p.title }), copyOf: p._id }), 'pages');
  const status = (p: PageSummary) => (!p.published ? <span className="tag">{tr('Brouillon')}</span> : p.pending ? <span className="tag tag-warn">{tr('Modifications à publier')}</span> : <span className="tag tag-ok">{tr('Publiée')}</span>);
  return (
    <>
      <PageHead title={tr('Pages')} intro={tr('Cliquez sur « Modifier » pour changer une page, puis sur « Publier » pour que les visiteurs voient vos changements.')}>{canEdit && <Button variant="primary" icon={<Plus size={16} />} onClick={() => setCreating(true)}>{tr('Nouvelle page')}</Button>}</PageHead>
      <Loader query={pages}>
        {() => (
          <>
            <TextField type="search" label={tr('Rechercher une page')} value={query} onChange={setQuery} />
            {!found.length && query && <p className="hint" role="status">{tr('Aucun résultat.')}</p>}
            <table>
              <thead><tr><th>{tr('Titre')}</th><th>{tr('Adresse')}</th><th>{tr('État')}</th><th>{tr('Modifiée')}</th>{second && <th>{tr('Traduction')}</th>}<th><span className="sr">{tr('Actions')}</span></th></tr></thead>
              <tbody>
                {found.map((p) => {
                  const home = settings.data?.homePageId === p._id;
                  return (
                    <tr key={p._id}>
                      <td><Link to={`/pages/${p._id}`}>{p.title}</Link>{home && <span className="tag">{tr('Accueil')}</span>}{p.restricted && <span className="tag">{tr('Réservée')}</span>}</td>
                      <td><code>{home ? '/' : `/${p.slug}`}</code></td>
                      <td>{status(p)}</td>
                      <td>{fmtDate(p.updatedAt)}<small> {p.updatedBy}</small></td>
                      {second && <td><OtherVersion collection="pages" doc={p} removable /></td>}
                      <td className="row-actions">
                        <Link className="btn" to={`/pages/${p._id}`}><Pencil size={15} />{canEdit ? tr('Modifier') : tr('Ouvrir')}</Link>
                        {p.published && <a className="btn btn-ghost btn-icon" href={home ? '/' : `/${p.slug}`} target="_blank" rel="noreferrer" title={tr('Voir la page')} aria-label={tr('Voir {title}', { title: p.title })}><ExternalLink size={16} /></a>}
                        {canEdit && (
                          <>
                            <Button variant="ghost" icon={<Copy size={16} />} title={tr('Dupliquer')} aria-label={tr('Dupliquer {title}', { title: p.title })} onClick={() => copy.mutate(p, { onSuccess: () => toast(tr('Page dupliquée')), onError: showError })} />
                            <Button variant="ghost" icon={<Download size={16} />} title={tr('Exporter')} aria-label={tr('Exporter {title}', { title: p.title })} onClick={() => download(`/api/export?scope=pages&id=${p._id}&media=1`)} />
                            <Button variant="ghost" icon={<Trash2 size={16} />} title={tr('Supprimer')} aria-label={tr('Supprimer {title}', { title: p.title })} onClick={async () => { if (await confirmAction({ title: tr('Supprimer « {title} »?', { title: p.title }), text: tr('La page et ses versions iront dans la corbeille, d’où vous pourrez la restaurer pendant 30 jours.'), action: tr('Supprimer'), danger: true })) remove.mutate(p._id, { onError: showError }); }} />
                          </>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <h2>{tr('En-tête, pied de page et barres latérales')}</h2>
            <p className="hint">{tr('Ces zones se répètent sur toutes les pages du site.')}</p>
            <ul className="list">{pages.data!.filter((p) => p.kind !== 'page' && !p.translationOf).sort((a, b) => ZONE_KINDS.indexOf(a.kind as ZoneKind) - ZONE_KINDS.indexOf(b.kind as ZoneKind)).map((p) => <li key={p._id}><span>{p.title} {status(p)}</span><OtherVersion collection="pages" doc={p} removable /><Link className="btn" to={`/pages/${p._id}`}><Pencil size={15} />{canEdit ? tr('Modifier') : tr('Ouvrir')}</Link></li>)}</ul>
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
  const canEdit = useCan('web');
  const remove = useAction((id: string) => api.del(`/api/templates/${id}`), 'templates');
  const card = (t: Template, own: boolean) => (
    <div key={t._id} className="tpl-card"><TemplateThumb t={t} /><strong>{trx(t.name)}</strong><small>{trx(t.description)}</small>
      {own && canEdit && <div className="row"><Button icon={<Download size={15} />} onClick={() => download(`/api/export?scope=templates&id=${t._id}&media=1`)}>{tr('Exporter')}</Button><Button variant="ghost" icon={<Trash2 size={15} />} aria-label={tr('Supprimer {name}', { name: t.name })} onClick={async () => { if (await confirmAction({ title: tr('Supprimer le modèle « {name} »?', { name: t.name }), text: tr('Les pages déjà créées avec ce modèle ne changent pas.'), action: tr('Supprimer'), danger: true })) remove.mutate(t._id, { onError: showError }); }} /></div>}
    </div>
  );
  return (
    <>
      <PageHead title={tr('Modèles de page')} intro={tr('Pour créer un modèle, ouvrez une page dans l\'éditeur, puis choisissez « Enregistrer comme modèle ».')} />
      {Boolean(custom.data?.length) && <><h2>{tr('Vos modèles')}</h2><div className="tpl-grid">{custom.data!.map((t) => card(t, true))}</div></>}
      <h2>{tr('Modèles fournis')}</h2>
      <Loader query={builtin}>{() => <div className="tpl-grid">{builtin.data!.map((t) => card(t, false))}</div>}</Loader>
    </>
  );
}
