import { Box, CalendarCheck, CalendarDays, ClipboardList, Database, FileDown, GalleryHorizontal, Handshake, Heading, Image, Languages, LayoutGrid, ListCollapse, ListTree, LogIn, Mail, MapPin, Megaphone, Menu, Milestone, Minus, Newspaper, PanelBottom, PanelsTopLeft, PanelTop, Pilcrow, Search, Share2, Table, Target, Timer, Video, type LucideIcon } from 'lucide-react';
import { Fragment, useState } from 'react';
import { Link } from 'react-router';
import { BLOCKS, getBlock } from '../catalog';
import { childrenOf, readingOrder, slugify, TABS_TYPE, tabsOf, type Block, type BlockTemplate, type Parent, type Section } from '@ologic/shared';
import { GRID_TEMPLATES } from '../catalog';
import { useApi } from '../api';
import { TextField } from '../ui';
import { containerOf, insertBlock, newSection } from './ops';
import { edit, openTab, select, useEditor, type Drag } from './store';
import { tr, locale } from '../i18n';

const ICONS: Record<string, LucideIcon> = { CalendarCheck, CalendarDays, ClipboardList, Database, FileDown, GalleryHorizontal, Handshake, Heading, Image, Languages, LayoutGrid, ListCollapse, ListTree, LogIn, Mail, MapPin, Megaphone, Menu, Milestone, Minus, Newspaper, PanelBottom, PanelsTopLeft, PanelTop, Pilcrow, Search, Share2, Table, Target, Timer, Video };

const draggable = (drag: Drag, name: string) => ({
  draggable: true,
  onDragStart: (e: React.DragEvent) => {
    e.dataTransfer.setData('text/plain', name);
    e.dataTransfer.effectAllowed = 'copyMove';
    setTimeout(() => useEditor.setState({ drag }));
  },
  onDragEnd: () => useEditor.setState({ drag: null, drop: null }),
});

const byName = new Intl.Collator(locale, { sensitivity: 'base' }).compare;
const PALETTE_BLOCKS = BLOCKS.filter((b) => b.type !== 'modele').sort((a, b) => byName(a.label, b.label));

/** Familles de la palette. Un bloc absent de cette liste va dans la dernière, pour rester visible. */
const GROUPS: [label: string, types: string[]][] = [
  [tr('Les plus utilisés'), ['title', 'paragraph', 'image', 'hero']],
  [tr('Texte et mise en page'), ['cards', 'accordion', 'tabs', 'table', 'separator', 'index', 'footer']],
  [tr('Médias'), ['carousel', 'video', 'downloads', 'map']],
  [tr('Activités'), ['events', 'activity', 'countdown', 'timeline']],
  [tr('Communauté'), ['form', 'poll', 'goal', 'sponsors', 'announcement', 'articles', 'products']],
  [tr('Navigation et comptes'), ['menu', 'search', 'language', 'login', 'share']],
];
const OTHERS = tr('Données et autres');
const groupOf = (type: string) => GROUPS.find(([, types]) => types.includes(type))?.[0] ?? OTHERS;

/** La section visée : celle de l'emplacement choisi, sinon celle de la sélection. */
function targetSection() {
  const { target, selection, content } = useEditor.getState();
  return target?.sectionId ?? (selection?.kind === 'section' ? selection.id : content.layout.sections.find((s) => s.blocks.some((b) => b.id === selection?.id))?.id) ?? null;
}

/** L'onglet visé par un clic dans la palette; un emplacement guide choisi est toujours dans la section. */
function targetTab(type: string): Parent | undefined {
  const { target, selection, content, openTabs } = useEditor.getState();
  return target ? undefined : containerOf(content, selection?.kind === 'block' ? selection.id : undefined, type, openTabs);
}

function addBlock(type: string) {
  const { target, device } = useEditor.getState();
  const inSection = targetSection();
  const parent = targetTab(type);
  let id = '';
  edit((c) => void (id = insertBlock(c, inSection, type, device, target?.placement, parent)));
  select({ kind: 'block', id });
}

/** Les blocs d'une grille; un bloc Onglets montre le contenu de chacun. */
function BlockTree({ section, parent, templates }: { section: Section; parent?: Parent; templates: BlockTemplate[] }) {
  const selection = useEditor((s) => s.selection);
  const name = (b: Block) => templates.find((t) => t._id === b.props.templateId)?.name ?? getBlock(b.type)?.label ?? b.type;
  return (
    <ol>
      {readingOrder(childrenOf(section.blocks, parent)).map((b) => (
        <li key={b.id}>
          <button type="button" aria-current={selection?.id === b.id || undefined} onClick={() => select({ kind: 'block', id: b.id })}>{name(b)}{typeof b.props.text === 'string' && b.props.text && <small> {b.props.text}</small>}</button>
          {b.type === TABS_TYPE && (
            <ol>
              {tabsOf(b).map((t, n) => (
                <li key={t.id}>
                  <button type="button" onClick={() => { openTab(b.id, t.id); select({ kind: 'block', id: b.id }); }}>{t.label || tr('Onglet {n}', { n: n + 1 })}</button>
                  <BlockTree section={section} parent={{ id: b.id, tab: t.id }} templates={templates} />
                </li>
              ))}
            </ol>
          )}
        </li>
      ))}
    </ol>
  );
}

export function Palette() {
  const [tab, setTab] = useState<'blocs' | 'grilles' | 'structure'>('blocs');
  const [query, setQuery] = useState('');
  const { content, selection, template } = useEditor();
  // Un bloc modèle ne peut pas en contenir un autre.
  const templates = useApi<BlockTemplate[]>('blockTemplates', !template).data ?? [];
  // Sans accents ni majuscules.
  const wanted = slugify(query);
  const matches = (...texts: string[]) => slugify(texts.join(' ')).includes(wanted);
  const blocks = PALETTE_BLOCKS.filter((b) => matches(b.label, b.description));
  const models = templates.filter((t) => !t.translationOf && matches(t.name, t.description)).sort((a, b) => byName(a.name, b.name));
  return (
    <aside className="panel palette" aria-label={tr('Palette')}>
      <div className="tabs" role="tablist">
        {(['blocs', 'grilles', 'structure'] as const).map((t) => <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => setTab(t)}>{{ blocs: tr('Blocs'), grilles: tr('Grilles'), structure: tr('Structure') }[t]}</button>)}
      </div>
      <div className="panel-body">
        {tab === 'blocs' && (
          <div className="palette-list">
            <TextField type="search" label={tr('Rechercher un bloc')} value={query} onChange={setQuery} />
            {[...GROUPS.map(([label]) => label), OTHERS].map((group) => {
              const inside = blocks.filter((b) => groupOf(b.type) === group);
              // Les plus utilisés se lisent dans leur ordre d'usage, les autres par ordre alphabétique.
              const order = group === GROUPS[0]![0] ? GROUPS[0]![1] : null;
              if (order) inside.sort((a, b) => order.indexOf(a.type) - order.indexOf(b.type));
              return inside.length > 0 && (
                <Fragment key={group}>
                  <h3>{group}</h3>
                  {inside.map((b) => {
                    const Icon = ICONS[b.icon] ?? Box;
                    return <button key={b.type} type="button" className="palette-item" title={b.description} data-type={b.type} onClick={() => addBlock(b.type)} {...draggable({ kind: 'new', type: b.type, span: b.defaultSpan }, b.label)}><Icon size={18} />{b.label}</button>;
                  })}
                </Fragment>
              );
            })}
            {!blocks.length && !models.length && <p className="hint" role="status">{tr('Aucun bloc trouvé.')}</p>}
            <p className="hint">{tr('Glissez un bloc dans la page, ou cliquez pour l\'ajouter à la section choisie.')}</p>
            {!template && (
              <>
                <h3>{tr('Blocs modèles')}</h3>
                {models.map((t) => (
                  <button key={t._id} type="button" className="palette-item" title={t.description} data-template={t._id}
                    onClick={() => useEditor.setState({ pending: { templateId: t._id, sectionId: targetSection(), placement: useEditor.getState().target?.placement, parent: targetTab('modele') } })}
                    {...draggable({ kind: 'new', type: 'modele', span: 12, templateId: t._id }, t.name)}><Box size={18} />{t.name}</button>
                ))}
                {!templates.length && <p className="hint">{tr('Aucun pour l\'instant.')} <Link to="/blocs-modeles">{tr('Créer un bloc modèle')}</Link></p>}
              </>
            )}
          </div>
        )}
        {tab === 'grilles' && (
          <div className="grid-list">
            {GRID_TEMPLATES.map((g) => (
              <button key={g.id} type="button" className="grid-item" data-grid={g.id} {...draggable({ kind: 'grid', id: g.id }, g.name)}
                onClick={() => {
                  const section = newSection(g);
                  edit((c) => {
                    const i = c.layout.sections.findIndex((s) => s.id === selection?.id || s.blocks.some((b) => b.id === selection?.id));
                    c.layout.sections.splice(i < 0 ? c.layout.sections.length : i + 1, 0, section);
                  });
                  select({ kind: 'section', id: section.id });
                }}>
                <span className="grid-thumb">{g.zones.map((z, i) => <i key={i} style={{ gridColumn: `${z.col}/span ${z.span}`, gridRow: `${z.row}/span ${z.rowSpan}` }} />)}</span>
                {g.name}
              </button>
            ))}
            <p className="hint">{tr('Une grille ajoute une section. Ses emplacements guident la mise en page sans la limiter.')}</p>
          </div>
        )}
        {tab === 'structure' && (
          <ol className="tree">
            {content.layout.sections.map((s) => (
              <li key={s.id}>
                <button type="button" aria-current={selection?.id === s.id || undefined} onClick={() => select({ kind: 'section', id: s.id })}>{s.name || tr('Section')}</button>
                <BlockTree section={s} templates={templates} />
              </li>
            ))}
          </ol>
        )}
      </div>
    </aside>
  );
}
