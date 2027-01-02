import { ArrowLeft } from 'lucide-react';
import { useState } from 'react';
import { Guard } from '@ologic/blocks';
import { getBlock } from '../catalog';
import { childrenOf, DEVICES, effectivePlacements, SIDEBAR_WIDTH, sideOf, SIDES, slugify, zSlug, type Block, type Content, type Device, type Section, type Side, type Style } from '@ologic/shared';
import { useCan } from '../api';
import { CodeEditor } from '../components/CodeEditor';
import { ImageInput } from '../components/MediaPicker';
import { TemplateBlockFields } from '../components/TemplateForm';
import { Button, Empty, Field, NumberField, SelectField, TextArea, TextField, Toggle } from '../ui';
import { DataPanel } from './DataPanel';
import { findBlock, placeBlock, removeBlock, pruneTabs, siblingsOf } from './ops';
import { PropFields } from './PropFields';
import { edit, select, useEditor } from './store';
import { SimpleStylePanel, StylePanel } from './StylePanel';
import { setAdvanced, useAdvanced } from './advanced';
import { TemplateInspector } from './TemplateInspector';
import { tr } from '../i18n';

const DEVICE_LABEL = { desktop: 'ordinateur', tablet: 'tablette', mobile: 'mobile' };
/** « Tout le monde » n'enregistre rien : c'est la valeur par défaut. */
function VisibilityField({ value, onChange, help }: { value?: 'public' | 'members'; onChange: (v: 'members' | undefined) => void; help?: string }) {
  return <SelectField label={tr('Visible par')} help={help} value={value === 'members' ? 'members' : ''} options={[{ value: '', label: tr('Tout le monde') }, { value: 'members', label: tr('Les personnes connectées') }]} onChange={(v) => onChange(v ? 'members' : undefined)} />;
}

/** Rien n'est enregistré tant que l'élément est visible partout. */
function HideOnField({ value = [], onChange }: { value?: Device[]; onChange: (v: Device[] | undefined) => void }) {
  const label = { desktop: tr('Masquer sur ordinateur'), tablet: tr('Masquer sur tablette'), mobile: tr('Masquer sur mobile') };
  return (
    <>
      {DEVICES.map((device) => (
        <Toggle key={device} label={label[device]} checked={value.includes(device)} onChange={(hidden) => {
          const next = DEVICES.filter((d) => (d === device ? hidden : value.includes(d)));
          onChange(next.length ? next : undefined);
        }} />
      ))}
      <p className="hint">{tr('Le contenu reste dans la page : ce n’est pas une protection.')}</p>
    </>
  );
}

type Tab = 'contenu' | 'disposition' | 'style' | 'donnees' | 'css';

function Tabs<T extends string>({ tabs, value, onChange }: { tabs: [T, string][]; value: T; onChange: (t: T) => void }) {
  return <div className="tabs" role="tablist">{tabs.map(([t, l]) => <button key={t} type="button" role="tab" aria-selected={t === value} onClick={() => onChange(t)}>{l}</button>)}</div>;
}

function BlockInspector({ block, section, error }: { block: Block; section: Section; error?: string }) {
  const [tab, setTab] = useState<Tab>('contenu');
  const device = useEditor((s) => s.device);
  const def = getBlock(block.type);
  const p = effectivePlacements(childrenOf(section.blocks, block.parent), device).get(block.id)!;
  const update = (fn: (b: Block) => void, key: string) => edit((c) => { const f = findBlock(c, block.id); if (f) fn(f.block); }, `${block.id}:${key}`);
  const place = (patch: Partial<typeof p>) => edit((c) => placeBlock(findBlock(c, block.id)!.section, block.id, device, { ...p, ...patch }), `${block.id}:place`);
  const custom = device !== 'desktop' && block.layout[device] !== undefined;
  const advanced = useAdvanced((s) => s.advanced);
  // Un onglet avancé reste offert quand le bloc s'en sert déjà.
  const tabs: [Tab, string][] = [['contenu', tr('Contenu')]];
  if (advanced || block.visibility || block.hideOn) tabs.push(['disposition', tr('Disposition')]);
  tabs.push(['style', tr('Style')]);
  if (def?.bindable && (advanced || def.bindsList || block.binding || error)) tabs.push(['donnees', tr('Données')]);
  if (advanced || block.css) tabs.push(['css', 'CSS']);
  const shown = tabs.some(([t]) => t === tab) ? tab : 'contenu';
  return (
    <>
      <h2 className="panel-title">{def?.label ?? block.type}</h2>
      <Tabs<Tab> value={shown} onChange={setTab} tabs={tabs} />
      <div className="panel-body" key={block.id}>
        {shown === 'contenu' && block.type === 'modele' && <TemplateBlockFields props={block.props} onChange={(props, key) => update((b) => void (b.props = props), key)} />}
        {shown === 'contenu' && block.type !== 'modele' && (def ? <PropFields def={def} props={block.props} blockId={block.id} onChange={(k, v) => edit((c) => { const f = findBlock(c, block.id); if (f) { f.block.props[k] = v; pruneTabs(f.section); } }, `${block.id}:${k}`)} /> : <Empty>{tr('Bloc inconnu')}</Empty>)}
        {shown === 'disposition' && (
          <>
            <VisibilityField value={block.visibility} onChange={(v) => update((b) => void (b.visibility = v), 'visibility')} />
            <HideOnField value={block.hideOn} onChange={(v) => update((b) => void (b.hideOn = v), 'hideOn')} />
            <p className="hint">{tr('Position pour l\'écran :')} <strong>{DEVICE_LABEL[device]}</strong></p>
            <div className="two">
              <NumberField label={tr('Colonne')} min={1} max={12} value={p.col} onChange={(col) => place({ col, span: Math.min(p.span, 13 - col) })} />
              <NumberField label={tr('Largeur (colonnes)')} min={1} max={13 - p.col} value={p.span} onChange={(span) => place({ span })} />
              <NumberField label={tr('Rangée')} min={1} max={200} value={p.row} onChange={(row) => place({ row })} />
              <NumberField label={tr('Hauteur (rangées)')} min={1} max={50} value={p.rowSpan} onChange={(rowSpan) => place({ rowSpan })} />
            </div>
            {custom ? (
              <Button onClick={() => edit((c) => siblingsOf(findBlock(c, block.id)!.section, block.id).forEach((b) => delete b.layout[device as 'tablet']))}>{tr('Rétablir la disposition automatique')}</Button>
            ) : device !== 'desktop' && <p className="hint">{device === 'mobile' ? tr('Disposition automatique : les blocs s’empilent en pleine largeur.') : tr('Disposition automatique : identique à l’ordinateur.')} {tr('Déplacez un bloc pour la personnaliser.')}</p>}
          </>
        )}
        {shown === 'style' && (advanced
          ? <StylePanel style={block.style} device={device} onChange={(fn) => update((b) => fn((b.style[device] ??= {}) as Style), `style-${device}`)} />
          : <SimpleStylePanel textSize={block.type === 'paragraph'} style={block.style} device={device} onChange={(fn) => update((b) => fn((b.style[device] ??= {}) as Style), `style-${device}`)} />)}
        {shown === 'donnees' && <DataPanel block={block} error={error} onChange={(b) => update((x) => void (x.binding = b), 'binding')} onProp={(k, v) => update((x) => void (x.props[k] = v), k)} />}
        {shown === 'css' && (
          <>
            <p className="hint">{tr('Ce CSS ne touche que ce bloc. Écrivez des propriétés seules (')}<code>color: red;</code>{tr(') ou des règles pour ses éléments (')}<code>h2 {'{ … }'}</code>, <code>&amp;:hover {'{ … }'}</code>).</p>
            <CodeEditor label={tr('CSS du bloc')} value={block.css} onChange={(v) => update((b) => void (b.css = v), 'css')} />
          </>
        )}
      </div>
    </>
  );
}

function SectionInspector({ section }: { section: Section }) {
  const [tab, setTab] = useState<'reglages' | 'style'>('reglages');
  const device = useEditor((s) => s.device);
  const advanced = useAdvanced((s) => s.advanced);
  const update = (fn: (s: Section) => void, key: string) => edit((c) => { const s = c.layout.sections.find((x) => x.id === section.id); if (s) fn(s); }, `${section.id}:${key}`);
  return (
    <>
      <h2 className="panel-title">{tr('Section')}</h2>
      <Tabs value={tab} onChange={setTab} tabs={[['reglages', tr('Réglages')], ['style', tr('Style')]]} />
      <div className="panel-body" key={section.id}>
        {tab === 'reglages' ? (
          <>
            <TextField label={tr('Nom')} help={tr('Visible dans l\'éditeur seulement.')} value={section.name} onChange={(v) => update((s) => void (s.name = v), 'name')} />
            <SelectField label={tr('Largeur du contenu')} value={section.width} options={[{ value: 'contained', label: tr('Centrée') }, { value: 'full', label: tr('Pleine largeur') }]} onChange={(v) => update((s) => void (s.width = v as Section['width']), 'width')} />
            <Toggle label={tr('Section réductible')} checked={!!section.collapse} onChange={(on) => update((s) => void (s.collapse = on ? { title: '', open: false } : undefined), 'collapse')} />
            {section.collapse && (
              <>
                <TextField label={tr('Titre affiché')} help={tr('Les visiteurs cliquent ce titre pour ouvrir ou fermer la section.')} value={section.collapse.title} onChange={(v) => update((s) => void (s.collapse!.title = v), 'collapse-title')} />
                <Toggle label={tr('Ouverte au départ')} checked={section.collapse.open} onChange={(v) => update((s) => void (s.collapse!.open = v), 'collapse-open')} />
              </>
            )}
            <VisibilityField value={section.visibility} onChange={(v) => update((s) => void (s.visibility = v), 'visibility')} />
            <HideOnField value={section.hideOn} onChange={(v) => update((s) => void (s.hideOn = v), 'hideOn')} />
            {section.zones.length > 0 && <Button onClick={() => update((s) => void (s.zones = []), 'zones')}>{tr('Retirer les emplacements guides')}</Button>}
          </>
        ) : advanced ? <StylePanel section style={section.style} device={device} onChange={(fn) => update((s) => fn((s.style[device] ??= {}) as Style), `style-${device}`)} />
          : <SimpleStylePanel section style={section.style} device={device} onChange={(fn) => update((s) => fn((s.style[device] ??= {}) as Style), `style-${device}`)} />}
      </div>
    </>
  );
}

/** Largeur et état de départ d'une barre latérale; chaque personne peut ensuite les changer pour elle. */
function SidebarSettings({ value = { width: SIDEBAR_WIDTH.initial, collapsed: false } }: { value?: Content['sidebar'] }) {
  const set = (patch: Partial<NonNullable<Content['sidebar']>>) => edit((c) => void (c.sidebar = { ...value, ...patch }), 'sidebar');
  return (
    <>
      <Field label={tr('Largeur : {width} px', { width: value.width })}>{(id) => <input id={id} type="range" min={SIDEBAR_WIDTH.min} max={SIDEBAR_WIDTH.max} step={10} value={value.width} onChange={(e) => set({ width: Number(e.target.value) })} />}</Field>
      <Toggle label={tr('Repliée par défaut')} checked={value.collapsed} onChange={(collapsed) => set({ collapsed })} />
      <p className="hint">{tr('Cette barre apparaît sur toutes les pages une fois publiée, sauf celles qui la masquent. Les visiteurs peuvent la replier et changer sa largeur.')}</p>
    </>
  );
}

/** Rien n'est enregistré tant qu'aucune barre n'est masquée. */
function HiddenSidebars({ value = [] }: { value?: Side[] }) {
  const label = { left: tr('Masquer la barre latérale gauche'), right: tr('Masquer la barre latérale droite') };
  return SIDES.map((side) => (
    <Toggle key={side} label={label[side]} checked={value.includes(side)} onChange={(hidden) => edit((c) => {
      const next = SIDES.filter((s) => (s === side ? hidden : value.includes(s)));
      if (next.length) c.hideSidebars = next;
      else delete c.hideSidebars;
    }, 'sidebars')} />
  ));
}

/** Réglages affichés quand rien n'est sélectionné. */
function DocumentInspector() {
  const template = useEditor((s) => s.template);
  return template ? <TemplateInspector /> : <PageInspector />;
}

function PageInspector() {
  const { content, slug, page } = useEditor();
  const [tab, setTab] = useState<'page' | 'css'>('page');
  const slugCheck = zSlug.safeParse(slug);
  const advanced = useAdvanced((s) => s.advanced);
  const withCss = advanced || Boolean(content.css);
  const shown = withCss ? tab : 'page';
  const seo = (patch: Partial<typeof content.seo>) => edit((c) => void Object.assign(c.seo, patch), 'seo');
  return (
    <>
      <h2 className="panel-title">{page?.kind === 'page' ? tr('Page') : content.title}</h2>
      {withCss && <Tabs value={shown} onChange={setTab} tabs={[['page', tr('Réglages')], ['css', 'CSS']]} />}
      <div className="panel-body">
        {shown === 'css' ? (
          <>
            <p className="hint">{tr('Ce CSS s\'applique à cette page seulement. Le CSS de tout le site se trouve dans Thèmes.')}</p>
            <CodeEditor label={tr('CSS de la page')} height="420px" value={content.css} onChange={(v) => edit((c) => void (c.css = v), 'css')} />
          </>
        ) : page?.kind === 'page' ? (
          <>
            <TextField label={tr('Titre')} value={content.title} onChange={(v) => edit((c) => void (c.title = v), 'title')} />
            <Field label={tr('Adresse')} help={tr('La fin de l’adresse web, par exemple /contact.')} error={slugCheck.success ? undefined : slugCheck.error.issues[0].message}>
              {(id) => <div className="row"><span className="prefix">/</span><input id={id} value={slug} onChange={(e) => useEditor.setState({ slug: e.target.value })} onBlur={() => !zSlug.safeParse(slug).success && useEditor.setState({ slug: slug.split('/').map(slugify).filter(Boolean).join('/') || page.slug })} /></div>}
            </Field>
            <VisibilityField value={content.visibility} help={tr('Une page réservée demande de se connecter.')} onChange={(v) => edit((c) => void (c.visibility = v), 'visibility')} />
            <HiddenSidebars value={content.hideSidebars} />
            <h3>{tr('Moteurs de recherche et partage')}</h3>
            <TextField label={tr('Titre affiché')} placeholder={content.title} value={content.seo.title} onChange={(title) => seo({ title })} />
            <TextArea label={tr('Description')} value={content.seo.description} onChange={(description) => seo({ description })} />
            <ImageInput label={tr('Image de partage')} value={content.seo.image} onChange={(image) => seo({ image })} />
            <Toggle label={tr('Cacher aux moteurs de recherche')} checked={content.seo.noindex} onChange={(noindex) => seo({ noindex })} />
          </>
        ) : page && sideOf(page.kind) ? <SidebarSettings value={content.sidebar} /> : <p className="hint">{tr('Cette zone apparaît sur toutes les pages du site.')}</p>}
      </div>
    </>
  );
}

export function Inspector({ errors }: { errors: Record<string, string> }) {
  const { content, selection, page, template } = useEditor();
  const canEdit = useCan('web');
  const advanced = useAdvanced((s) => s.advanced);
  const found = selection?.kind === 'block' ? findBlock(content, selection.id) : null;
  const section = selection?.kind === 'section' ? content.layout.sections.find((s) => s.id === selection.id) : null;
  return (
    <aside className="panel inspector" aria-label={tr('Propriétés')}>
      {/* Hors du fieldset : la navigation reste possible en lecture seule. */}
      {(found || section) && (
        <button type="button" className="inspector-back" onClick={() => select(null)}>
          <ArrowLeft size={15} />{template ? tr('Réglages du modèle') : page?.kind === 'page' ? tr('Réglages de la page') : tr('Réglages de la zone')}
        </button>
      )}
      {canEdit && <div className="inspector-advanced"><Toggle label={tr('Réglages avancés')} checked={advanced} onChange={setAdvanced} /></div>}
      <fieldset className="plain" disabled={!canEdit}>
        {found ? (
          <Guard key={found.block.id} watch={[found.block]} fallback={
            <div className="panel-body">
              <Empty>{tr('Les réglages de ce bloc ne peuvent pas être affichés.')}</Empty>
              <Button variant="danger" onClick={() => { edit((c) => removeBlock(c, found.block.id)); select(null); }}>{tr('Supprimer le bloc')}</Button>
            </div>
          }>
            <BlockInspector block={found.block} section={found.section} error={errors[found.block.id]} />
          </Guard>
        ) : section ? <SectionInspector section={section} /> : <DocumentInspector />}
      </fieldset>
    </aside>
  );
}
