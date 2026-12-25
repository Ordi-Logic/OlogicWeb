import { produce } from 'immer';
import { create } from 'zustand';
import type { Content, Device, Page, Placement } from '@ologic/shared';

export type Selection = { kind: 'block' | 'section'; id: string } | null;
export type Drag = { kind: 'new'; type: string; span: number } | { kind: 'move'; id: string; span: number; rowSpan: number; grabCol: number } | { kind: 'grid'; id: string };
export type Drop = { sectionId: string; placement: Placement } | { sectionIndex: number } | null;

interface State {
  page: Page | null;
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
  drag: Drag | null;
  drop: Drop;
}
const EMPTY: Content = { title: '', seo: { title: '', description: '', image: '', noindex: false }, css: '', layout: { sections: [] } };
const HISTORY = 100;

export const useEditor = create<State>(() => ({
  page: null, content: EMPTY, slug: '', version: 0, saved: { content: EMPTY, slug: '' }, past: [], future: [], lastEdit: { key: '', at: 0 }, selection: null, target: null, device: 'desktop', drag: null, drop: null,
}));
const { setState: set, getState: get } = useEditor;

export function loadPage(page: Page) {
  set({ page, content: page.draft, slug: page.slug, version: page.version, saved: { content: page.draft, slug: page.slug }, past: [], future: [], lastEdit: { key: '', at: 0 }, selection: null, target: null, drag: null, drop: null });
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
export const select = (selection: Selection) => set({ selection, target: null });
export const isDirty = (s: State = get()) => s.content !== s.saved.content || s.slug !== s.saved.slug;
