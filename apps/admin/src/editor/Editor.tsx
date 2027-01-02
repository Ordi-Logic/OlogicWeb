import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ClipboardPaste, ExternalLink, Eye, FileText, History, LayoutTemplate, MoreHorizontal, Plus, Redo2, SlidersHorizontal, Undo2 } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useBlocker, useNavigate, useParams } from 'react-router';
import { sideOf, zSlug, type Content, type Page, type Settings } from '@ologic/shared';
import { api, ApiError, useApi, useCan } from '../api';
import { Button, confirmAction, download, LoadError, Modal, showError, TextField, toast } from '../ui';
import { Canvas, handleKey } from './Canvas';
import { InsertTemplate } from './InsertTemplate';
import { Inspector } from './Inspector';
import { Palette } from './Palette';
import { Resizer, usePanelWidth } from './Resizer';
import { DeviceSwitch, useRenderContext, type EditorContext } from './shared';
import { useClipboard } from './clipboard';
import { isDirty, loadPage, paste, redo, undo, useEditor } from './store';
import { DocLang, OtherVersion } from '../components/Translations';
import { Revisions } from '../components/Revisions';
import { AddToMenu } from '../components/AddToMenu';
import { tr } from '../i18n';

type SaveState = { status: 'saved' | 'dirty' | 'saving' } | { status: 'error'; message: string } | { status: 'conflict'; message: string; version: number };

/** Enregistrement automatique, une requête à la fois. */
function useAutosave(id: string, enabled: boolean) {
  const [state, setState] = useState<SaveState>({ status: 'saved' });
  const running = useRef<Promise<boolean> | null>(null);
  const { content, slug, saved } = useEditor();

  const save = useCallback(async (force?: number): Promise<boolean> => {
    // Plusieurs appels peuvent attendre : chacun repart après le précédent, avec la version à jour.
    while (running.current) await running.current;
    const s = useEditor.getState();
    if (!isDirty(s) && force === undefined) return true;
    if (!zSlug.safeParse(s.slug).success) {
      setState({ status: 'error', message: tr('L\'adresse de la page est invalide') });
      return false;
    }
    setState({ status: 'saving' });
    running.current = api.put<Page>(`/api/pages/${id}`, { version: force ?? s.version, slug: s.slug, draft: s.content })
      .then((page) => {
        useEditor.setState({ version: page.version, saved: { content: s.content, slug: s.slug } });
        setState({ status: isDirty() ? 'dirty' : 'saved' });
        return true;
      })
      .catch((e: ApiError) => {
        setState(e.status === 409 && e.details?.version ? { status: 'conflict', message: e.message, version: e.details.version } : { status: 'error', message: e.message });
        return false;
      })
      .finally(() => (running.current = null));
    return running.current;
  }, [id]);

  const dirty = content !== saved.content || slug !== saved.slug;
  useEffect(() => {
    if (!enabled || !dirty) return;
    setState((s) => (s.status === 'conflict' ? s : { status: 'dirty' }));
    const timer = setTimeout(() => void save(), 1200);
    return () => clearTimeout(timer);
  }, [content, slug, dirty, enabled, save]);
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (isDirty()) e.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);
  return { state, setState, save };
}

function SaveTemplate({ content, onClose }: { content: Content; onClose: () => void }) {
  const [name, setName] = useState(content.title);
  const client = useQueryClient();
  const save = () => api.post('/api/templates', { name, content }).then(() => { toast(tr('Modèle enregistré')); void client.invalidateQueries({ queryKey: ['templates'] }); onClose(); }).catch(showError);
  return <Modal title={tr('Enregistrer comme modèle')} onClose={onClose} footer={<><Button onClick={onClose}>{tr('Annuler')}</Button><Button variant="primary" disabled={!name.trim()} onClick={save}>{tr('Enregistrer')}</Button></>}><TextField label={tr('Nom du modèle')} value={name} onChange={setName} /></Modal>;
}

export default function Editor() {
  const id = useParams().id!;
  const navigate = useNavigate();
  const client = useQueryClient();
  const canEdit = useCan('web');
  const clip = useClipboard((s) => s.clip);
  const { page, content, past, future, saved, selection } = useEditor();
  const settings = useApi<Settings>('settings');
  const docLang = page?._id === id ? page.lang : undefined;
  // La page doit être connue pour demander le contexte dans sa langue.
  const base = useApi<EditorContext>(docLang ? `editor/context?lang=${docLang}` : 'editor/context', page?._id === id);
  const [error, setError] = useState<Error | null>(null);
  const [modal, setModal] = useState<'revisions' | 'template' | null>(null);
  const [publishing, setPublishing] = useState(false);
  /** Page dont la première publication vient d'avoir lieu. */
  const [offerMenu, setOfferMenu] = useState('');
  /** Sur un écran étroit, un seul panneau à la fois. */
  const [view, setView] = useState<'palette' | 'stage' | 'inspector'>('stage');
  // Après un ajout ou un choix dans la palette, on revient à la page.
  useEffect(() => setView((v) => (v === 'palette' ? 'stage' : v)), [content, selection]);
  const [paletteWidth, setPaletteWidth] = usePanelWidth('palette');
  const [inspectorWidth, setInspectorWidth] = usePanelWidth('inspector');
  const { state, setState, save } = useAutosave(id, canEdit && page?._id === id);
  const { ctx, errors } = useRenderContext(base.data, content);

  // La page demandée : la réponse à une demande dépassée est ignorée.
  const wanted = useRef(id);
  const reload = useCallback(() => {
    setError(null);
    return api.get<Page>(`/api/pages/${id}`)
      .then((p) => { if (wanted.current !== id) return; loadPage(p); setState({ status: 'saved' }); })
      .catch((e: Error) => {
        if (wanted.current !== id) return;
        // Une page déjà affichée le reste.
        if (useEditor.getState().page?._id === id) showError(e);
        else setError(e);
      });
  }, [id, setState]);
  useEffect(() => { wanted.current = id; void reload(); }, [reload, id]);
  useEffect(() => {
    if (!canEdit) return;
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [canEdit]);

  // Quitter l'éditeur enregistre d'abord; en cas d'échec, on demande quoi faire.
  const blocker = useBlocker(useCallback(({ nextLocation, currentLocation }: { nextLocation: { pathname: string }; currentLocation: { pathname: string } }) => canEdit && isDirty() && nextLocation.pathname !== currentLocation.pathname, [canEdit]));
  useEffect(() => {
    if (blocker.state !== 'blocked') return;
    void save().then(async (ok) => {
      if (ok || (await confirmAction({ title: tr('Quitter sans enregistrer?'), text: tr('Les dernières modifications n\'ont pas pu être enregistrées et seront perdues.'), action: tr('Quitter'), danger: true }))) blocker.proceed();
      else blocker.reset();
    });
  }, [blocker, save]);
  useEffect(() => () => void ['pages', 'editor'].forEach((k) => client.invalidateQueries({ queryKey: [k] })), [client]);

  const publish = async () => {
    setPublishing(true);
    try {
      if (!(await save())) return;
      const first = !useEditor.getState().page?.published;
      const next = await api.post<Page>(`/api/pages/${id}/publish`, { version: useEditor.getState().version });
      useEditor.setState({ version: next.version, page: next });
      toast(next.kind === 'page' ? tr('Page publiée') : tr('Zone publiée sur tout le site'));
      void client.invalidateQueries({ queryKey: ['pages'] });
      // Les traductions suivent les menus de leur langue; l'accueil se trouve déjà.
      if (first && next.kind === 'page' && !next.translationOf && next._id !== settings.data?.homePageId) setOfferMenu(next._id);
    } catch (e) {
      showError(e);
    } finally {
      setPublishing(false);
    }
  };
  const unpublish = async () => {
    if (await confirmAction({ title: tr('Retirer du site?'), text: tr('Les visiteurs ne verront plus ce contenu. Le brouillon est conservé : vous pourrez le publier de nouveau.'), action: tr('Retirer'), danger: true })) await act('unpublish', tr('Page retirée du site'));
  };
  const act = async (path: string, message: string) => {
    if (!(await save())) return;
    await api.post(`/api/pages/${id}/${path}`, { version: useEditor.getState().version }).then(reload).then(() => toast(message)).catch(showError);
  };

  if (error) return <LoadError error={error} retry={reload} />;
  if (base.error && !base.data) return <LoadError error={base.error} retry={base.refetch} />;
  if (!page || page._id !== id || !ctx || !base.data) return <p className="loading">{tr('Chargement de l\'éditeur…')}</p>;
  const label = { saved: tr('Brouillon enregistré'), dirty: tr('Modifications en cours'), saving: tr('Enregistrement…'), error: tr('Non enregistré'), conflict: tr('Conflit') }[state.status];

  // Adresse publique d'une page en ligne; une traduction est sous le code de sa langue.
  const prefix = page.lang ? `/${page.lang}` : '';
  const address = (page.translationOf ?? page._id) === settings.data?.homePageId ? prefix || '/' : `${prefix}/${saved.slug}`;

  return (
    <DocLang value={docLang}>
    <div className="editor">
      <header className="editor-bar">
        <Button variant="ghost" icon={<ArrowLeft size={18} />} aria-label={tr('Retour aux pages')} title={tr('Retour aux pages')} onClick={() => navigate('/pages')} />
        <strong className="editor-title">{content.title}</strong>
        <span className={`save save-${state.status}`} role="status" title={'message' in state ? state.message : undefined}>{canEdit ? label : tr('Lecture seule')}</span>
        <DeviceSwitch />
        <div className="editor-actions">
          <OtherVersion collection="pages" doc={page} />
          {canEdit && <><Button variant="ghost" icon={<Undo2 size={17} />} aria-label={tr('Annuler')} title={tr('Annuler (Ctrl+Z)')} disabled={!past.length} onClick={undo} /><Button variant="ghost" icon={<Redo2 size={17} />} aria-label={tr('Rétablir')} title={tr('Rétablir (Ctrl+Maj+Z)')} disabled={!future.length} onClick={redo} /><Button variant="ghost" icon={<ClipboardPaste size={17} />} aria-label={tr('Coller')} title={tr('Coller le bloc ou la section copiés (Ctrl+V)')} disabled={!clip} onClick={paste}><span className="bar-label">{tr('Coller')}</span></Button></>}
          <Button variant="ghost" icon={<Eye size={17} />} aria-label={tr('Aperçu')} title={tr('Aperçu dans un nouvel onglet')} onClick={async () => { const tab = window.open('', '_blank'); if (canEdit) await save(); if (tab) tab.location.href = `/api/pages/${id}/preview`; }}><span className="bar-label">{tr('Aperçu')}</span></Button>
          <Button variant="ghost" icon={<History size={17} />} aria-label={tr('Versions')} title={tr('Versions publiées')} onClick={() => setModal('revisions')}><span className="bar-label">{tr('Versions')}</span></Button>
          {canEdit && (
            <details className="menu">
              <summary aria-label={tr('Autres actions')} title={tr('Autres actions')}><MoreHorizontal size={17} /></summary>
              <div onClick={(e) => e.currentTarget.parentElement!.removeAttribute('open')}>
                <button type="button" onClick={() => setModal('template')}><LayoutTemplate size={15} /> {tr('Enregistrer comme modèle')}</button>
                <button type="button" onClick={async () => { if (await save()) download(`/api/export?scope=pages&id=${id}&media=1`); }}>{tr('Exporter en JSON')}</button>
                {(page.kind === 'page' || sideOf(page.kind)) && page.published && <button type="button" onClick={() => void unpublish()}>{tr('Retirer du site')}</button>}
              </div>
            </details>
          )}
          {page.kind === 'page' && page.published && <a className="btn" href={address} target="_blank" rel="noreferrer"><ExternalLink size={15} />{tr('Voir la page')}</a>}
          {canEdit && <Button variant="primary" busy={publishing} disabled={state.status === 'conflict'} onClick={publish}>{tr('Publier')}</Button>}
        </div>
      </header>
      {state.status === 'error' && <div className="banner banner-error" role="alert">{state.message}<Button onClick={() => void save()}>{tr('Réessayer')}</Button></div>}
      {state.status === 'conflict' && (
        <div className="banner banner-error" role="alert">{state.message}
          <Button onClick={() => void reload()}>{tr('Charger l\'autre version')}</Button>
          <Button variant="danger" onClick={() => void save(state.version)}>{tr('Garder la mienne')}</Button>
        </div>
      )}
      {offerMenu === id && <AddToMenu key={id} pageId={id} title={content.title} onClose={() => setOfferMenu('')} />}
      <div className={canEdit ? 'editor-main' : 'editor-main editor-readonly'} data-view={view} style={{ '--palette-width': paletteWidth && `${paletteWidth}px`, '--inspector-width': inspectorWidth && `${inspectorWidth}px` } as React.CSSProperties}>
        {canEdit && <><Palette /><Resizer panel="palette" width={paletteWidth} onChange={setPaletteWidth} /></>}
        <div className="stage"><Canvas ctx={ctx} theme={base.data.theme} header={base.data.header} footer={base.data.footer} left={base.data.left} right={base.data.right} canEdit={canEdit} /></div>
        <Resizer panel="inspector" width={inspectorWidth} onChange={setInspectorWidth} />
        <Inspector errors={errors} />
      </div>
      <nav className="editor-tabs" aria-label={tr('Panneaux de l’éditeur')}>
        {canEdit && <button type="button" aria-pressed={view === 'palette'} onClick={() => setView('palette')}><Plus size={18} />{tr('Ajouter')}</button>}
        <button type="button" aria-pressed={view === 'stage'} onClick={() => setView('stage')}><FileText size={18} />{tr('Aperçu de la page')}</button>
        <button type="button" aria-pressed={view === 'inspector'} onClick={() => setView('inspector')}><SlidersHorizontal size={18} />{selection ? tr('Modifier') : tr('Réglages')}</button>
      </nav>
      {modal === 'revisions' && <Revisions url={`pages/${id}/revisions`} action={tr('Reprendre comme brouillon')} onClose={() => setModal(null)} onRestore={async (rev) => { setModal(null); await act(`restore/${rev}`, tr('Version reprise comme brouillon')); }} />}
      <InsertTemplate />
      {modal === 'template' && <SaveTemplate content={content} onClose={() => setModal(null)} />}
    </div>
    </DocLang>
  );
}
