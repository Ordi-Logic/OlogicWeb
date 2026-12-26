import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Eye, History, LayoutTemplate, MoreHorizontal, Redo2, Undo2 } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useBlocker, useNavigate, useParams } from 'react-router';
import { zSlug, type Content, type Page } from '@ologic/shared';
import { api, ApiError, useApi, useCan } from '../api';
import { Button, confirmAction, download, Empty, fmtDate, Loader, Modal, showError, TextField, toast } from '../ui';
import { Canvas, handleKey } from './Canvas';
import { InsertTemplate } from './InsertTemplate';
import { Inspector } from './Inspector';
import { Palette } from './Palette';
import { Resizer, usePanelWidth } from './Resizer';
import { DeviceSwitch, useRenderContext, type EditorContext } from './shared';
import { isDirty, loadPage, redo, undo, useEditor } from './store';

type SaveState = { status: 'saved' | 'dirty' | 'saving' } | { status: 'error'; message: string } | { status: 'conflict'; message: string; version: number };

/** Enregistrement automatique, une requête à la fois. */
function useAutosave(id: string, enabled: boolean) {
  const [state, setState] = useState<SaveState>({ status: 'saved' });
  const running = useRef<Promise<boolean> | null>(null);
  const { content, slug, saved } = useEditor();

  const save = useCallback(async (force?: number): Promise<boolean> => {
    if (running.current) await running.current;
    const s = useEditor.getState();
    if (!isDirty(s) && force === undefined) return true;
    if (!zSlug.safeParse(s.slug).success) {
      setState({ status: 'error', message: "L'adresse de la page est invalide" });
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

function Revisions({ id, onClose, onRestore }: { id: string; onClose: () => void; onRestore: (rev: string) => void }) {
  const list = useApi<{ _id: string; publishedAt: string; by: string }[]>(`pages/${id}/revisions`);
  const canEdit = useCan('ecriture');
  return (
    <Modal title="Versions publiées" onClose={onClose}>
      <Loader query={list}>
        {() => list.data!.length ? (
          <ul className="list">{list.data!.map((r) => <li key={r._id}><span>{fmtDate(r.publishedAt)} <small>{r.by}</small></span>{canEdit && <Button onClick={() => onRestore(r._id)}>Reprendre comme brouillon</Button>}</li>)}</ul>
        ) : <Empty>Chaque publication sera conservée ici.</Empty>}
      </Loader>
    </Modal>
  );
}

function SaveTemplate({ content, onClose }: { content: Content; onClose: () => void }) {
  const [name, setName] = useState(content.title);
  const client = useQueryClient();
  const save = () => api.post('/api/templates', { name, content }).then(() => { toast('Modèle enregistré'); void client.invalidateQueries({ queryKey: ['templates'] }); onClose(); }).catch(showError);
  return <Modal title="Enregistrer comme modèle" onClose={onClose} footer={<><Button onClick={onClose}>Annuler</Button><Button variant="primary" disabled={!name.trim()} onClick={save}>Enregistrer</Button></>}><TextField label="Nom du modèle" value={name} onChange={setName} /></Modal>;
}

export default function Editor() {
  const id = useParams().id!;
  const navigate = useNavigate();
  const client = useQueryClient();
  const canEdit = useCan('ecriture');
  const base = useApi<EditorContext>('editor/context');
  const { page, content, past, future } = useEditor();
  const [error, setError] = useState<Error | null>(null);
  const [modal, setModal] = useState<'revisions' | 'template' | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [paletteWidth, setPaletteWidth] = usePanelWidth('palette');
  const [inspectorWidth, setInspectorWidth] = usePanelWidth('inspector');
  const { state, setState, save } = useAutosave(id, canEdit && page?._id === id);
  const { ctx, errors } = useRenderContext(base.data, content);

  const reload = useCallback(() => api.get<Page>(`/api/pages/${id}`).then((p) => { loadPage(p); setState({ status: 'saved' }); }).catch(setError), [id, setState]);
  useEffect(() => { void reload(); }, [reload]);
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
      if (ok || (await confirmAction({ title: 'Quitter sans enregistrer?', text: "Les dernières modifications n'ont pas pu être enregistrées et seront perdues.", action: 'Quitter', danger: true }))) blocker.proceed();
      else blocker.reset();
    });
  }, [blocker, save]);
  useEffect(() => () => void ['pages', 'editor'].forEach((k) => client.invalidateQueries({ queryKey: [k] })), [client]);

  const publish = async () => {
    setPublishing(true);
    try {
      if (!(await save())) return;
      const next = await api.post<Page>(`/api/pages/${id}/publish`, { version: useEditor.getState().version });
      useEditor.setState({ version: next.version, page: next });
      toast(next.kind === 'page' ? 'Page publiée' : 'Zone publiée sur tout le site');
      void client.invalidateQueries({ queryKey: ['pages'] });
    } catch (e) {
      showError(e);
    } finally {
      setPublishing(false);
    }
  };
  const act = async (path: string, message: string) => {
    if (!(await save())) return;
    await api.post(`/api/pages/${id}/${path}`, { version: useEditor.getState().version }).then(reload).then(() => toast(message)).catch(showError);
  };

  if (error) return <Empty>{error.message}</Empty>;
  if (!page || page._id !== id || !ctx || !base.data) return <p className="loading">Chargement de l'éditeur…</p>;
  const label = { saved: 'Brouillon enregistré', dirty: 'Modifications en cours', saving: 'Enregistrement…', error: 'Non enregistré', conflict: 'Conflit' }[state.status];

  return (
    <div className="editor">
      <header className="editor-bar">
        <Button variant="ghost" icon={<ArrowLeft size={18} />} aria-label="Retour aux pages" title="Retour aux pages" onClick={() => navigate('/pages')} />
        <strong className="editor-title">{content.title}</strong>
        <span className={`save save-${state.status}`} role="status" title={'message' in state ? state.message : undefined}>{canEdit ? label : 'Lecture seule'}</span>
        <DeviceSwitch />
        <div className="editor-actions">
          {canEdit && <><Button variant="ghost" icon={<Undo2 size={17} />} aria-label="Annuler" title="Annuler (Ctrl+Z)" disabled={!past.length} onClick={undo} /><Button variant="ghost" icon={<Redo2 size={17} />} aria-label="Rétablir" title="Rétablir (Ctrl+Maj+Z)" disabled={!future.length} onClick={redo} /></>}
          <Button variant="ghost" icon={<Eye size={17} />} aria-label="Aperçu" title="Aperçu dans un nouvel onglet" onClick={async () => { const tab = window.open('', '_blank'); if (canEdit) await save(); if (tab) tab.location.href = `/api/pages/${id}/preview`; }} />
          <Button variant="ghost" icon={<History size={17} />} aria-label="Versions" title="Versions publiées" onClick={() => setModal('revisions')} />
          {canEdit && (
            <details className="menu">
              <summary aria-label="Autres actions" title="Autres actions"><MoreHorizontal size={17} /></summary>
              <div onClick={(e) => e.currentTarget.parentElement!.removeAttribute('open')}>
                <button type="button" onClick={() => setModal('template')}><LayoutTemplate size={15} /> Enregistrer comme modèle</button>
                <button type="button" onClick={async () => { if (await save()) download(`/api/export?scope=pages&id=${id}&media=1`); }}>Exporter en JSON</button>
                {page.kind === 'page' && page.published && <button type="button" onClick={() => act('unpublish', 'Page retirée du site')}>Retirer du site</button>}
              </div>
            </details>
          )}
          {canEdit && <Button variant="primary" busy={publishing} disabled={state.status === 'conflict'} onClick={publish}>Publier</Button>}
        </div>
      </header>
      {state.status === 'error' && <div className="banner banner-error" role="alert">{state.message}<Button onClick={() => void save()}>Réessayer</Button></div>}
      {state.status === 'conflict' && (
        <div className="banner banner-error" role="alert">{state.message}
          <Button onClick={() => void reload()}>Charger l'autre version</Button>
          <Button variant="danger" onClick={() => void save(state.version)}>Garder la mienne</Button>
        </div>
      )}
      <div className={canEdit ? 'editor-main' : 'editor-main editor-readonly'} style={{ '--palette-width': paletteWidth && `${paletteWidth}px`, '--inspector-width': inspectorWidth && `${inspectorWidth}px` } as React.CSSProperties}>
        {canEdit && <><Palette /><Resizer panel="palette" width={paletteWidth} onChange={setPaletteWidth} /></>}
        <div className="stage"><Canvas ctx={ctx} theme={base.data.theme} header={base.data.header} footer={base.data.footer} canEdit={canEdit} /></div>
        <Resizer panel="inspector" width={inspectorWidth} onChange={setInspectorWidth} />
        <Inspector errors={errors} />
      </div>
      {modal === 'revisions' && <Revisions id={id} onClose={() => setModal(null)} onRestore={async (rev) => { setModal(null); await act(`restore/${rev}`, 'Version reprise comme brouillon'); }} />}
      <InsertTemplate />
      {modal === 'template' && <SaveTemplate content={content} onClose={() => setModal(null)} />}
    </div>
  );
}
