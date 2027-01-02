/*
 * Blocs Onglets. Leur contenu reste dans la liste à plat de la section : `parent` désigne l'onglet qui le contient,
 * et chaque onglet forme sa propre grille.
 */
import { readingOrder } from './grid';
import type { Block, Parent } from './schema/layout';

export const TABS_TYPE = 'tabs';

export interface Tab { id: string; label: string }

export const tabsOf = (block: Pick<Block, 'props'>): Tab[] => (Array.isArray(block.props.tabs) ? (block.props.tabs as Tab[]).filter((t) => t?.id) : []);

export const sameParent = (a?: Parent, b?: Parent) => a?.id === b?.id && a?.tab === b?.tab;

/** Les blocs d'une même grille : ceux de l'onglet `parent`, ou ceux de la section. */
export const childrenOf = (blocks: Block[], parent?: Parent) => blocks.filter((b) => sameParent(b.parent, parent));

/** Les blocs d'une section, répartis par grille. */
export function grids(blocks: Block[]): Block[][] {
  const out = new Map<string, Block[]>([['', []]]);
  for (const b of blocks) {
    const key = b.parent ? `${b.parent.id}/${b.parent.tab}` : '';
    if (!out.has(key)) out.set(key, []);
    out.get(key)!.push(b);
  }
  return [...out.values()];
}

/** Écarte les blocs dont l'onglet n'existe pas ou plus. Un onglet ne contient pas d'autres onglets. */
export function dropOrphans(blocks: Block[]): Block[] {
  if (!blocks.some((b) => b.parent)) return blocks;
  const tabs = new Map(blocks.filter((b) => b.type === TABS_TYPE && !b.parent).map((b) => [b.id, new Set(tabsOf(b).map((t) => t.id))]));
  return blocks.filter((b) => !b.parent || (b.type !== TABS_TYPE && tabs.get(b.parent.id)?.has(b.parent.tab)));
}

/** Blocs d'une section dans l'ordre d'affichage : le contenu d'un bloc Onglets le suit, onglet par onglet. */
export const displayOrder = (blocks: Block[]): Block[] =>
  readingOrder(childrenOf(blocks)).flatMap((b) => (b.type === TABS_TYPE ? [b, ...tabsOf(b).flatMap((t) => readingOrder(childrenOf(blocks, { id: b.id, tab: t.id })))] : [b]));
