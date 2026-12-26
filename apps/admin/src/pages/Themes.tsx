import { Copy, Download, Pencil, Plus, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import type { RenderContext } from '@ologic/blocks';
import { FONTS, fontFaces, zTokens, type Content, type Device, type FontKey, type Page, type Settings, type Theme, type Tokens } from '@ologic/shared';
import { api, useAction, useApi, useCan } from '../api';
import { CodeEditor } from '../components/CodeEditor';
import { ColorInput } from '../components/ColorInput';
import { ThemeParts } from '../components/ThemeParts';
import { SiteFrame } from '../editor/SiteFrame';
import { CssInput } from '../editor/StylePanel';
import { themeSample } from '../editor/themeSample';
import { Button, confirmAction, download, Field, Loader, PageHead, SelectField, showError, TextArea, TextField, toast } from '../ui';

function ThemeSample({ t }: { t: Tokens }) {
  const c = t.colors;
  return (
    <div className="theme-sample" style={{ background: c.background, color: c.text, borderColor: c.border, fontFamily: FONTS[t.fontBody].stack }}>
      <span style={{ fontFamily: FONTS[t.fontHeading].stack, fontWeight: Number(t.headingWeight) || 700, fontSize: 26, lineHeight: 1.1 }}>Titre de page</span>
      <span style={{ color: c.muted }}>Un aperçu du texte courant.</span>
      <span className="row"><b style={{ background: c.primary, color: c.onPrimary, borderRadius: t.radius }}>Bouton</b>{[c.surface, c.primary, c.accent].map((x, i) => <i key={i} style={{ background: x, borderColor: c.border }} />)}</span>
    </div>
  );
}

export function Themes() {
  const themes = useApi<Theme[]>('themes');
  const settings = useApi<Settings>('settings');
  const admin = useCan('admin');
  const navigate = useNavigate();
  const activate = useAction((activeThemeId: string) => api.put('/api/settings', { activeThemeId }), 'settings', 'editor');
  const copy = useAction((t: Partial<Theme>) => api.post<Theme>('/api/themes', { name: `${t.name} (copie)`, description: t.description, tokens: t.tokens, css: t.css }), 'themes');
  const remove = useAction((id: string) => api.del(`/api/themes/${id}`), 'themes');
  return (
    <>
      <PageHead title="Thèmes" intro="Un thème réunit les couleurs, les polices, les espacements et le CSS de tout le site.">{admin && <Button variant="primary" icon={<Plus size={16} />} onClick={() => copy.mutate({ name: 'Nouveau thème', description: '', tokens: zTokens.parse({}), css: '' }, { onSuccess: (t) => navigate(`/themes/${t._id}`), onError: showError })}>Nouveau thème</Button>}</PageHead>
      <style>{fontFaces(Object.keys(FONTS) as FontKey[])}</style>
      <Loader query={themes}>
        {() => (
          <div className="theme-grid">
            {themes.data!.map((t) => {
              const active = settings.data?.activeThemeId === t._id;
              return (
                <article key={t._id} className="theme-card" data-active={active || undefined}>
                  <ThemeSample t={t.tokens} />
                  <h2>{t.name}{active && <span className="tag tag-ok">Actif</span>}</h2>
                  <p>{t.description}</p>
                  {admin && (
                    <div className="row">
                      {!active && <Button variant="primary" onClick={() => activate.mutate(t._id, { onSuccess: () => toast(`Thème « ${t.name} » activé`), onError: showError })}>Activer</Button>}
                      <Link className="btn" to={`/themes/${t._id}`}><Pencil size={15} />Modifier</Link>
                      <Button variant="ghost" icon={<Copy size={15} />} title="Dupliquer" aria-label={`Dupliquer ${t.name}`} onClick={() => copy.mutate(t, { onError: showError })} />
                      <Button variant="ghost" icon={<Download size={15} />} title="Exporter" aria-label={`Exporter ${t.name}`} onClick={() => download(`/api/export?scope=themes&id=${t._id}`)} />
                      {!active && <Button variant="ghost" icon={<Trash2 size={15} />} title="Supprimer" aria-label={`Supprimer ${t.name}`} onClick={async () => { if (await confirmAction({ title: `Supprimer « ${t.name} »?`, text: 'Le thème sera supprimé définitivement. Vous pouvez d’abord l’exporter.', action: 'Supprimer', danger: true })) remove.mutate(t._id, { onError: showError }); }} />}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </Loader>
    </>
  );
}

const COLORS: [keyof Tokens['colors'], string][] = [['background', 'Fond'], ['surface', 'Surface'], ['text', 'Texte'], ['muted', 'Texte secondaire'], ['primary', 'Principale'], ['onPrimary', 'Texte sur principale'], ['accent', 'Accent'], ['border', 'Bordures']];
const FONT_OPTIONS = Object.entries(FONTS).map(([value, f]) => ({ value, label: f.label }));

function ThemeForm({ theme }: { theme: Theme }) {
  const [d, setD] = useState(theme);
  const [tab, setTab] = useState<'reglages' | 'composants' | 'css'>('reglages');
  const [preview, setPreview] = useState<'accueil' | 'composants'>('accueil');
  const [device, setDevice] = useState<Device>('desktop');
  const context = useApi<{ ctx: RenderContext; header: Content | null; footer: Content | null }>('editor/context');
  const settings = useApi<Settings>('settings');
  const home = useApi<Page>(`pages/${settings.data?.homePageId}`, Boolean(settings.data?.homePageId));
  const admin = useCan('admin');
  const save = useAction((t: Theme) => api.put<Theme>(`/api/themes/${t._id}`, t), 'themes', 'editor');
  const dirty = JSON.stringify(d) !== JSON.stringify(theme);
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (dirty) e.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  const tokens = (patch: Partial<Tokens>) => setD({ ...d, tokens: { ...d.tokens, ...patch } });
  const size = (key: 'baseSize' | 'lineHeight' | 'radius' | 'space' | 'containerWidth' | 'headingWeight', label: string) => <CssInput label={label} value={d.tokens[key]} onChange={(v) => v && tokens({ [key]: v })} />;
  const homeContent = home.data?.published ?? home.data?.draft;
  const shown = context.data && (preview === 'composants' ? themeSample(context.data.ctx) : homeContent && { content: homeContent, ctx: context.data.ctx });
  return (
    <div className="theme-editor">
      <PageHead title={d.name || 'Thème'}>
        <SelectField label="Aperçu" value={preview} options={[{ value: 'accueil', label: 'Page d’accueil' }, { value: 'composants', label: 'Composants' }]} onChange={(v) => setPreview(v as typeof preview)} />
        <SelectField label="Écran" value={device} options={[{ value: 'desktop', label: 'Ordinateur' }, { value: 'tablet', label: 'Tablette' }, { value: 'mobile', label: 'Mobile' }]} onChange={(v) => setDevice(v as Device)} />
        {admin && <Button variant="primary" busy={save.isPending} disabled={!dirty} onClick={() => save.mutate(d, { onSuccess: () => toast('Thème enregistré'), onError: showError })}>Enregistrer</Button>}
      </PageHead>
      <div className="theme-main">
        <div className="panel">
          <div className="tabs" role="tablist"><button type="button" role="tab" aria-selected={tab === 'reglages'} onClick={() => setTab('reglages')}>Réglages</button><button type="button" role="tab" aria-selected={tab === 'composants'} onClick={() => { setTab('composants'); setPreview('composants'); }}>Composants</button><button type="button" role="tab" aria-selected={tab === 'css'} onClick={() => setTab('css')}>CSS du site</button></div>
          <fieldset className="plain panel-body" disabled={!admin}>
            {tab === 'css' ? (
              <>
                <p className="hint">Variables utiles : <code>--primary</code>, <code>--accent</code>, <code>--surface</code>, <code>--space</code>, <code>--radius</code>. Classes : <code>.ol-section</code>, <code>.ol-b-title</code>, <code>.ol-card</code>, <code>.ol-button</code>. Les réglages de l’onglet Composants deviennent des variables <code>--ol-…</code>, par exemple <code>--ol-field-radius</code>, et l’emportent sur ce CSS.</p>
                <CodeEditor label="CSS du site" height="calc(100vh - 330px)" readOnly={!admin} value={d.css} onChange={(css) => setD((x) => ({ ...x, css }))} />
              </>
            ) : tab === 'composants' ? (
              <ThemeParts value={d.tokens.parts} onChange={(parts) => tokens({ parts })} />
            ) : (
              <>
                <TextField label="Nom" value={d.name} onChange={(name) => setD({ ...d, name })} />
                <TextArea label="Description" rows={2} value={d.description} onChange={(description) => setD({ ...d, description })} />
                <h3>Couleurs</h3>
                {COLORS.map(([k, l]) => <ColorInput key={k} theme={false} label={l} value={d.tokens.colors[k]} onChange={(v) => tokens({ colors: { ...d.tokens.colors, [k]: v } })} />)}
                <h3>Texte</h3>
                <SelectField label="Police des titres" value={d.tokens.fontHeading} options={FONT_OPTIONS} onChange={(v) => tokens({ fontHeading: v as FontKey })} />
                <SelectField label="Police du texte" value={d.tokens.fontBody} options={FONT_OPTIONS} onChange={(v) => tokens({ fontBody: v as FontKey })} />
                <Field label={`Contraste des tailles de titres : ${d.tokens.scale}`}>{(id) => <input id={id} type="range" min={1.05} max={1.6} step={0.01} value={d.tokens.scale} onChange={(e) => tokens({ scale: Number(e.target.value) })} />}</Field>
                <fieldset className="box-input"><legend>Mesures</legend>{size('baseSize', 'Texte')}{size('headingWeight', 'Graisse des titres')}{size('lineHeight', 'Interligne')}{size('radius', 'Arrondi')}{size('space', 'Espacement')}{size('containerWidth', 'Largeur du site')}</fieldset>
              </>
            )}
          </fieldset>
        </div>
        <div className="stage">{context.data && shown && <SiteFrame content={shown.content} ctx={shown.ctx} theme={d} header={context.data.header} footer={context.data.footer} device={device} />}</div>
      </div>
    </div>
  );
}
export function ThemeEditor() {
  const { id } = useParams();
  const theme = useApi<Theme>(`themes/${id}`);
  return <Loader query={theme}>{() => <ThemeForm key={id} theme={theme.data!} />}</Loader>;
}
