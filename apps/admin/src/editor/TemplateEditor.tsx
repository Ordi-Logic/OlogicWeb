import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ClipboardPaste, Redo2, Undo2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import type { BlockTemplate } from '@ologic/shared';
import { api, useApi, useCan } from '../api';
import { Button, LoadError, showError, toast } from '../ui';
import { Canvas, handleKey } from './Canvas';
import { Inspector } from './Inspector';
import { Palette } from './Palette';
import { Resizer, usePanelWidth } from './Resizer';
import { DeviceSwitch, useRenderContext, type EditorContext } from './shared';
import { useClipboard } from './clipboard';
import { isDirty, loadTemplate, paste, redo, undo, useEditor } from './store';
import { DocLang, OtherVersion } from '../components/Translations';
import { tr } from '../i18n';
import { useUnsaved } from '../components/Unsaved';

const NO_ERRORS = {};

/** Éditeur visuel d'un bloc modèle. L'enregistrement est manuel : un modèle suivi modifie aussitôt le site. */
export default function TemplateEditor() {
  const id = useParams().id!;
  const navigate = useNavigate();
  const client = useQueryClient();
  const canEdit = useCan('web');
  const clip = useClipboard((s) => s.clip);
  const { content, template, past, future } = useEditor();
  const [link, setLink] = useState<Pick<BlockTemplate, 'lang' | 'translationOf'>>({});
  const docLang = link.lang;
  const base = useApi<EditorContext>(docLang ? `editor/context?lang=${docLang}` : 'editor/context');
  const dirty = useEditor((s) => isDirty(s));
  const [loaded, setLoaded] = useState('');
  const [error, setError] = useState<Error | null>(null);
  const [saving, setSaving] = useState(false);
  const [paletteWidth, setPaletteWidth] = usePanelWidth('palette');
  const [inspectorWidth, setInspectorWidth] = usePanelWidth('inspector');

  // Les champs du modèle s'affichent tels quels, même ceux qui portent le nom d'une variable du site.
  const plain = useMemo(() => {
    if (!base.data) return undefined;
    const vars = { ...base.data.ctx.vars };
    for (const f of template?.fields ?? []) delete vars[f.key];
    return { ...base.data, ctx: { ...base.data.ctx, vars } };
  }, [base.data, template?.fields]);
  const { ctx, errors } = useRenderContext(plain, content);

  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let stale = false;
    setError(null);
    api.get<BlockTemplate>(`/api/blockTemplates/${id}`)
      .then((t) => { if (stale) return; loadTemplate(t); setLink(t); setLoaded(id); })
      .catch((e: Error) => { if (!stale) setError(e); });
    return () => {
      stale = true;
      useEditor.setState({ template: null, savedTemplate: null });
    };
  }, [id, attempt]);
  useEffect(() => {
    if (!canEdit) return;
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [canEdit]);
  const save = async () => {
    const s = useEditor.getState();
    const meta = s.template!;
    setSaving(true);
    try {
      await api.put(`/api/blockTemplates/${id}`, { ...meta, fields: meta.fields.map((f) => ({ ...f, options: f.options.map((o) => o.trim()).filter(Boolean) })), layout: s.content.layout, css: s.content.css });
      // Ce qui a été modifié pendant l'envoi reste à enregistrer.
      useEditor.setState({ saved: { content: s.content, slug: s.slug }, savedTemplate: meta });
      toast(tr('Bloc modèle enregistré'));
      await Promise.all(['blockTemplates', 'editor'].map((k) => client.invalidateQueries({ queryKey: [k] })));
    } catch (e) {
      showError(e);
    } finally {
      setSaving(false);
    }
  };

  useUnsaved(canEdit && dirty, () => { if (!saving && useEditor.getState().template?.name.trim()) void save(); });

  if (error) return <LoadError error={error} retry={() => setAttempt((n) => n + 1)} />;
  if (base.error && !base.data) return <LoadError error={base.error} retry={base.refetch} />;
  if (loaded !== id || !template || !ctx || !base.data) return <p className="loading">{tr('Chargement de l\'éditeur…')}</p>;

  return (
    <DocLang value={docLang}>
    <div className="editor">
      <header className="editor-bar">
        <Button variant="ghost" icon={<ArrowLeft size={18} />} aria-label={tr('Retour aux blocs modèles')} title={tr('Retour aux blocs modèles')} onClick={() => navigate('/blocs-modeles')} />
        <strong className="editor-title">{template.name}</strong>
        <span className={`save save-${dirty ? 'dirty' : 'saved'}`} role="status">{!canEdit ? tr('Lecture seule') : dirty ? tr('Non enregistré') : tr('Enregistré')}</span>
        <DeviceSwitch />
        <div className="editor-actions">
          <OtherVersion collection="blockTemplates" doc={{ _id: id, translationOf: link.translationOf }} />
          {canEdit && (
            <>
              <Button variant="ghost" icon={<Undo2 size={17} />} aria-label={tr('Annuler')} title={tr('Annuler (Ctrl+Z)')} disabled={!past.length} onClick={undo} />
              <Button variant="ghost" icon={<Redo2 size={17} />} aria-label={tr('Rétablir')} title={tr('Rétablir (Ctrl+Maj+Z)')} disabled={!future.length} onClick={redo} /><Button variant="ghost" icon={<ClipboardPaste size={17} />} aria-label={tr('Coller')} title={tr('Coller le bloc ou la section copiés (Ctrl+V)')} disabled={!clip} onClick={paste} />
              <Button variant="primary" busy={saving} disabled={!dirty || !template.name.trim()} onClick={save}>{tr('Enregistrer')}</Button>
            </>
          )}
        </div>
      </header>
      <div className={canEdit ? 'editor-main' : 'editor-main editor-readonly'} style={{ '--palette-width': paletteWidth && `${paletteWidth}px`, '--inspector-width': inspectorWidth && `${inspectorWidth}px` } as React.CSSProperties}>
        {canEdit && <><Palette /><Resizer panel="palette" width={paletteWidth} onChange={setPaletteWidth} /></>}
        <div className="stage"><Canvas ctx={ctx} theme={base.data.theme} header={null} footer={null} left={null} right={null} canEdit={canEdit} /></div>
        <Resizer panel="inspector" width={inspectorWidth} onChange={setInspectorWidth} />
        <Inspector errors={errors ?? NO_ERRORS} />
      </div>
    </div>
    </DocLang>
  );
}
