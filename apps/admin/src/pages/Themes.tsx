import { Copy, Download, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import type { RenderContext } from '@ologic/blocks';
import { fontFaces, zTokens, type Content, type Device, type FontKey, type Page, type Settings, type Theme, type Tokens } from '@ologic/shared';
import { FONTS } from '../catalog';
import { api, useAction, useApi, useCan } from '../api';
import { CodeEditor } from '../components/CodeEditor';
import { ColorInput } from '../components/ColorInput';
import { ThemeParts } from '../components/ThemeParts';
import { SiteFrame } from '../editor/SiteFrame';
import { CssInput } from '../editor/StylePanel';
import { themeSample } from '../editor/themeSample';
import { Button, confirmAction, download, Field, Loader, PageHead, SelectField, showError, TextArea, TextField, toast } from '../ui';
import { AiAssist } from '../components/AiAssist';
import { tr, trx } from '../i18n';
import { saveFailed, useDraft, useUnsaved } from '../components/Unsaved';

function ThemeSample({ t }: { t: Tokens }) {
  const c = t.colors;
  return (
    <div className="theme-sample" style={{ background: c.background, color: c.text, borderColor: c.border, fontFamily: FONTS[t.fontBody].stack }}>
      <span style={{ fontFamily: FONTS[t.fontHeading].stack, fontWeight: Number(t.headingWeight) || 700, fontSize: 26, lineHeight: 1.1 }}>{tr('Titre de page')}</span>
      <span style={{ color: c.muted }}>{tr('Un aperçu du texte courant.')}</span>
      <span className="row"><b style={{ background: c.primary, color: c.onPrimary, borderRadius: t.radius }}>{tr('Bouton')}</b>{[c.surface, c.primary, c.accent].map((x, i) => <i key={i} style={{ background: x, borderColor: c.border }} />)}</span>
    </div>
  );
}

export function Themes() {
  const themes = useApi<Theme[]>('themes');
  const settings = useApi<Settings>('settings');
  const library = useApi<Theme[]>('theme-library');
  const admin = useCan('admin');
  const navigate = useNavigate();
  const activate = useAction((activeThemeId: string) => api.put('/api/settings', { activeThemeId }), 'settings', 'editor');
  const copy = useAction((t: Partial<Theme>) => api.post<Theme>('/api/themes', { name: tr('{name} (copie)', { name: t.name ?? '' }), description: t.description, tokens: t.tokens, css: t.css }), 'themes');
  const add = useAction((id: string) => api.post<Theme>(`/api/theme-library/${id}`, {}), 'themes');
  const available = library.data?.filter((t) => !themes.data?.some((x) => x._id === t._id)) ?? [];
  const remove = useAction((id: string) => api.del(`/api/themes/${id}`), 'themes');
  return (
    <>
      <PageHead title={tr('Thèmes')} intro={tr('Un thème réunit les couleurs, les polices, les espacements et le CSS de tout le site.')}>{admin && <Button variant="primary" icon={<Plus size={16} />} onClick={() => copy.mutate({ name: tr('Nouveau thème'), description: '', tokens: zTokens.parse({}), css: '' }, { onSuccess: (t) => navigate(`/themes/${t._id}`), onError: showError })}>{tr('Nouveau thème')}</Button>}</PageHead>
      <style>{fontFaces(Object.keys(FONTS) as FontKey[])}</style>
      <Loader query={themes}>
        {() => (
          <div className="theme-grid">
            {themes.data!.map((t) => {
              const active = settings.data?.activeThemeId === t._id;
              return (
                <article key={t._id} className="theme-card" data-active={active || undefined}>
                  <ThemeSample t={t.tokens} />
                  <h2>{trx(t.name)}{active && <span className="tag tag-ok">{tr('Actif')}</span>}</h2>
                  <p>{trx(t.description)}</p>
                  {admin && (
                    <div className="row theme-actions">
                      {!active && <Button variant="primary" onClick={() => activate.mutate(t._id, { onSuccess: () => toast(tr('Thème « {name} » activé', { name: t.name })), onError: showError })}>{tr('Activer')}</Button>}
                      <Link className="btn" to={`/themes/${t._id}`}><Pencil size={15} />{tr('Modifier')}</Link>
                      <span className="row theme-icons">
                      <Button variant="ghost" icon={<Copy size={15} />} title={tr('Dupliquer')} aria-label={tr('Dupliquer {name}', { name: t.name })} onClick={() => copy.mutate(t, { onError: showError })} />
                      <Button variant="ghost" icon={<Download size={15} />} title={tr('Exporter')} aria-label={tr('Exporter {name}', { name: t.name })} onClick={() => download(`/api/export?scope=themes&id=${t._id}`)} />
                      {!active && <Button variant="ghost" icon={<Trash2 size={15} />} title={tr('Supprimer')} aria-label={tr('Supprimer {name}', { name: t.name })} onClick={async () => { if (await confirmAction({ title: tr('Supprimer « {name} »?', { name: t.name }), text: tr('Le thème sera supprimé définitivement. Vous pouvez d’abord l’exporter.'), action: tr('Supprimer'), danger: true })) remove.mutate(t._id, { onError: showError }); }} />}
                      </span>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </Loader>
      {themes.data && available.length > 0 && (
        <section className="theme-library">
          <h2>{tr('Thèmes disponibles')}</h2>
          <p className="hint">{tr('Ces thèmes sont fournis avec OlogicWeb. Ajoutez-en un au site pour l’activer ou le modifier.')}</p>
          <div className="theme-grid">
            {available.map((t) => (
              <article key={t._id} className="theme-card">
                <ThemeSample t={t.tokens} />
                <h2>{trx(t.name)}</h2>
                <p>{trx(t.description)}</p>
                {admin && <Button icon={<Plus size={15} />} aria-label={tr('Ajouter {name}', { name: t.name })} onClick={() => add.mutate(t._id, { onSuccess: () => toast(tr('Thème « {name} » ajouté', { name: t.name })), onError: showError })}>{tr('Ajouter')}</Button>}
              </article>
            ))}
          </div>
        </section>
      )}
    </>
  );
}

const COLORS: [keyof Tokens['colors'], string][] = [['background', tr('Fond')], ['surface', tr('Surface')], ['text', tr('Texte')], ['muted', tr('Texte secondaire')], ['primary', tr('Principale')], ['onPrimary', tr('Texte sur principale')], ['accent', tr('Accent')], ['border', tr('Bordures')]];
const FONT_OPTIONS = Object.entries(FONTS).map(([value, f]) => ({ value, label: f.label }));

function ThemeForm({ theme }: { theme: Theme }) {
  const { d, setD, dirty, rev, saved, reload, apply } = useDraft(theme);
  const [tab, setTab] = useState<'reglages' | 'composants' | 'css'>('reglages');
  const [preview, setPreview] = useState<'accueil' | 'composants'>('accueil');
  const [device, setDevice] = useState<Device>('desktop');
  const context = useApi<{ ctx: RenderContext; header: Content | null; footer: Content | null; left: Content | null; right: Content | null }>('editor/context');
  const settings = useApi<Settings>('settings');
  const home = useApi<Page>(`pages/${settings.data?.homePageId}`, Boolean(settings.data?.homePageId));
  const admin = useCan('admin');
  const save = useAction((t: Theme) => api.put<Theme>(`/api/themes/${t._id}`, t), 'themes', 'editor');
  const submit = (updatedAt = d.updatedAt) => {
    if (!admin || save.isPending) return;
    save.mutate({ ...d, updatedAt }, { onSuccess: (t) => { saved(t, d); toast(tr('Thème enregistré')); }, onError: (e) => void saveFailed(e, submit, async () => reload(await api.get<Theme>(`/api/themes/${theme._id}`))) });
  };
  useUnsaved(dirty, () => submit());
  const tokens = (patch: Partial<Tokens>) => setD({ ...d, tokens: { ...d.tokens, ...patch } });
  const size = (key: 'baseSize' | 'lineHeight' | 'radius' | 'space' | 'containerWidth' | 'headingWeight', label: string) => <CssInput label={label} value={d.tokens[key]} onChange={(v) => v && tokens({ [key]: v })} />;
  const homeContent = home.data?.published ?? home.data?.draft;
  const shown = context.data && (preview === 'composants' ? themeSample(context.data.ctx) : homeContent && { content: homeContent, ctx: context.data.ctx });
  return (
    <div className="theme-editor">
      <PageHead title={d.name || tr('Thème')}>
        <SelectField label={tr('Aperçu')} value={preview} options={[{ value: 'accueil', label: tr('Page d’accueil') }, { value: 'composants', label: tr('Composants') }]} onChange={(v) => setPreview(v as typeof preview)} />
        <SelectField label={tr('Écran')} value={device} options={[{ value: 'desktop', label: tr('Ordinateur') }, { value: 'tablet', label: tr('Tablette') }, { value: 'mobile', label: tr('Mobile') }]} onChange={(v) => setDevice(v as Device)} />
        {admin && <Button variant="primary" busy={save.isPending} disabled={!dirty} onClick={() => submit()}>{tr('Enregistrer')}</Button>}
      </PageHead>
      <div className="theme-main">
        <div key={rev} className="panel">
          <div className="tabs" role="tablist"><button type="button" role="tab" aria-selected={tab === 'reglages'} onClick={() => setTab('reglages')}>{tr('Réglages')}</button><button type="button" role="tab" aria-selected={tab === 'composants'} onClick={() => { setTab('composants'); setPreview('composants'); }}>{tr('Composants')}</button><button type="button" role="tab" aria-selected={tab === 'css'} onClick={() => setTab('css')}>{tr('CSS du site')}</button></div>
          <fieldset className="plain panel-body" disabled={!admin}>
            {tab === 'css' ? (
              <>
                <p className="hint">{tr('Variables utiles :')} <code>--primary</code>, <code>--accent</code>, <code>--surface</code>, <code>--space</code>, <code>--radius</code>{tr('. Classes :')} <code>.ol-section</code>, <code>.ol-b-title</code>, <code>.ol-card</code>, <code>.ol-button</code>{tr('. Les réglages de l’onglet Composants deviennent des variables')} <code>--ol-…</code>{tr(', par exemple')} <code>--ol-field-radius</code>{tr(', et l’emportent sur ce CSS.')}</p>
                <CodeEditor label={tr('CSS du site')} height="calc(100vh - 330px)" readOnly={!admin} value={d.css} onChange={(css) => setD((x) => ({ ...x, css }))} />
              </>
            ) : tab === 'composants' ? (
              <ThemeParts value={d.tokens.parts} onChange={(parts) => tokens({ parts })} />
            ) : (
              <>
                <TextField label={tr('Nom')} value={d.name} onChange={(name) => setD({ ...d, name })} />
                <TextArea label={tr('Description')} rows={2} value={d.description} onChange={(description) => setD({ ...d, description })} />
                {admin && <AiAssist actions={['theme']} text={() => JSON.stringify(d.tokens)} onResult={({ tokens: next }) => next && apply((x) => ({ ...x, tokens: { ...next, parts: x.tokens.parts } }))} />}
                <h3>{tr('Couleurs')}</h3>
                {COLORS.map(([k, l]) => <ColorInput key={k} theme={false} label={l} value={d.tokens.colors[k]} onChange={(v) => tokens({ colors: { ...d.tokens.colors, [k]: v } })} />)}
                <h3>{tr('Texte')}</h3>
                <SelectField label={tr('Police des titres')} value={d.tokens.fontHeading} options={FONT_OPTIONS} onChange={(v) => tokens({ fontHeading: v as FontKey })} />
                <SelectField label={tr('Police du texte')} value={d.tokens.fontBody} options={FONT_OPTIONS} onChange={(v) => tokens({ fontBody: v as FontKey })} />
                <Field label={tr('Contraste des tailles de titres : {scale}', { scale: d.tokens.scale })}>{(id) => <input id={id} type="range" min={1.05} max={1.6} step={0.01} value={d.tokens.scale} onChange={(e) => tokens({ scale: Number(e.target.value) })} />}</Field>
                <fieldset className="box-input"><legend>{tr('Mesures')}</legend>{size('baseSize', tr('Texte'))}{size('headingWeight', tr('Graisse des titres'))}{size('lineHeight', tr('Interligne'))}{size('radius', tr('Arrondi'))}{size('space', tr('Espacement'))}{size('containerWidth', tr('Largeur du site'))}</fieldset>
              </>
            )}
          </fieldset>
        </div>
        <div className="stage">{context.data && shown && <SiteFrame content={shown.content} ctx={shown.ctx} theme={d} header={context.data.header} footer={context.data.footer} left={context.data.left} right={context.data.right} device={device} />}</div>
      </div>
    </div>
  );
}
export function ThemeEditor() {
  const { id } = useParams();
  const theme = useApi<Theme>(`themes/${id}`);
  return <Loader query={theme}>{() => <ThemeForm key={id} theme={theme.data!} />}</Loader>;
}
