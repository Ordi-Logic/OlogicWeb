import { produce } from 'immer';
import { create } from 'zustand';
import type { BlockTemplate, Content, Device, Page, Parent, Placement } from '@ologic/shared';
import { copyClip, useClipboard } from './clipboard';
import { contentOf, findBlock, pasteClip } from './ops';

export type Selection = { kind: 'block' | 'section'; id: string } | null;
export type Drag = { kind: 'new'; type: string; span: number; templateId?: string } | { kind: 'move'; id: string; span: number; rowSpan: number; grabCol: number } | { kind: 'grid'; id: string };
export type Drop = { sectionId: string; placement: Placement; parent?: Parent } | { sectionIndex: number } | null;

/** Réglages d'un bloc modèle en cours d'édition, hors de sa mise en page. */
export type TemplateMeta = Pick<BlockTemplate, 'name' | 'description' | 'fields' | 'sync'>;

interface State {
  page: Page | null;
  /** Renseigné dans l'éditeur de bloc modèle seulement. */
  template: TemplateMeta | null;
  savedTemplate: TemplateMeta | null;
  /** Bloc modèle choisi, dont le formulaire reste à remplir avant l'insertion. */
  pending: { templateId: string; sectionId: string | null; placement?: Placement; parent?: Parent } | null;
  content: Content;
  slug: string;
  version: number;
  saved: { content: Content; slug: string };
  past: Content[];
  future: Content[];
  lastEdit: { key: string; at: number };
  selection: Selection;
  /** Emplacement choisi d'un clic, où ira le prochain bloc ajouté. */
  target: { sectionId: string; placement: Placement } | null;
  device: Device;
  /** Onglet affiché par bloc Onglets; un réglage d'écran, jamais enregistré. */
  openTabs: Record<string, string>;
  drag: Drag | null;
  drop: Drop;
}
const EMPTY: Content = { title: '', seo: { title: '', description: '', image: '', noindex: false }, css: '', layout: { sections: [] } };
const HISTORY = 100;

export const useEditor = create<State>(() => ({
  page: null, template: null, savedTemplate: null, pending: null, content: EMPTY, slug: '', version: 0, saved: { content: EMPTY, slug: '' }, past: [], future: [], lastEdit: { key: '', at: 0 }, selection: null, target: null, device: 'desktop', openTabs: {}, drag: null, drop: null,
}));
const { setState: set, getState: get } = useEditor;

export function loadPage(page: Page) {
  set({ page, content: page.draft, slug: page.slug, version: page.version, saved: { content: page.draft, slug: page.slug }, past: [], future: [], lastEdit: { key: '', at: 0 }, selection: null, target: null, drag: null, drop: null, template: null, savedTemplate: null, pending: null });
}

export function loadTemplate({ name, description, fields, sync, layout, css }: BlockTemplate) {
  const content = { ...EMPTY, title: name, css, layout };
  const template = { name, description, fields, sync };
  set({ page: null, content, slug: '', version: 0, saved: { content, slug: '' }, template, savedTemplate: template, past: [], future: [], lastEdit: { key: '', at: 0 }, selection: null, target: null, drag: null, drop: null, pending: null });
}

/** Modifie le contenu. Les modifications rapprochées de même `key` forment une seule étape d'annulation. */
export function edit(fn: (c: Content) => void, key = '') {
  const s = get();
  const content = produce(s.content, (d) => void fn(d));
  if (content === s.content) return;
  const merge = key !== '' && s.lastEdit.key === key && Date.now() - s.lastEdit.at < 1000 && s.past.length > 0;
  set({ content, past: merge ? s.past : [...s.past.slice(-HISTORY), s.content], future: [], lastEdit: { key, at: Date.now() } });
}

/** Geste continu (redimensionner, marges) : chaque mouvement repart de l'état initial. */
export function startGesture() {
  const base = get().content;
  return {
    move: (fn: (c: Content) => void) => set({ content: produce(base, (d) => void fn(d)) }),
    end: () => {
      if (get().content !== base) set((s) => ({ past: [...s.past.slice(-HISTORY), base], future: [], lastEdit: { key: '', at: 0 } }));
    },
  };
}

export function undo() {
  const { past, future, content } = get();
  if (past.length) set({ content: past.at(-1)!, past: past.slice(0, -1), future: [content, ...future], lastEdit: { key: '', at: 0 } });
}
export function redo() {
  const { past, future, content } = get();
  if (future.length) set({ content: future[0], past: [...past, content], future: future.slice(1), lastEdit: { key: '', at: 0 } });
}
export const openTab = (blockId: string, tab: string) => {
  if (get().openTabs[blockId] !== tab) set((s) => ({ openTabs: { ...s.openTabs, [blockId]: tab } }));
};
export const select = (selection: Selection) => {
  // Un bloc rangé dans un onglet fermé doit se voir.
  const parent = selection?.kind === 'block' ? findBlock(get().content, selection.id)?.block.parent : undefined;
  if (parent) openTab(parent.id, parent.tab);
  set({ selection, target: null });
};
/** Copie le bloc ou la section choisis. */
export function copySelection(): boolean {
  const { content, selection } = get();
  if (!selection) return false;
  const found = selection.kind === 'block' ? findBlock(content, selection.id) : null;
  const section = content.layout.sections.find((s) => s.id === selection.id);
  if (found) copyClip({ kind: 'block', block: found.block, children: contentOf(found.section, found.block.id) });
  else if (section) copyClip({ kind: 'section', section });
  return Boolean(found || section);
}

export function paste() {
  const { clip } = useClipboard.getState();
  if (!clip) return;
  const { selection, target, template, openTabs } = get();
  let pasted: Selection = null;
  edit((c) => void (pasted = pasteClip(c, clip, selection, target, template !== null, openTabs)));
  if (pasted) select(pasted);
}
export const isDirty = (s: State = get()) => s.content !== s.saved.content || s.slug !== s.saved.slug || s.template !== s.savedTemplate;
