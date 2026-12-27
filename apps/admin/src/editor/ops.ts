import { getBlock } from '@ologic/blocks';
import { effectivePlacements, freeZones, newId, overlaps, resolveCollisions, type Block, type Content, type Device, type GridTemplate, type Placement, type Section } from '@ologic/shared';
import { tr } from '../i18n';
import { freshBlock, freshSection, type Clip } from './clipboard';

/* Opérations sur un brouillon Immer : elles modifient directement l'objet reçu. */

export function findBlock(content: Content, id: string): { section: Section; block: Block; index: number } | null {
  for (const section of content.layout.sections) {
    const index = section.blocks.findIndex((b) => b.id === id);
    if (index >= 0) return { section, block: section.blocks[index], index };
  }
  return null;
}

const same = (a: Placement, b: Placement) => a.col === b.col && a.span === b.span && a.row === b.row && a.rowSpan === b.rowSpan;

/** Enregistre les positions d'un écran. La tablette ne garde que ce qui diffère de l'ordinateur. */
function store(section: Section, device: Device, placements: Map<string, Placement>) {
  for (const b of section.blocks) {
    const p = { ...placements.get(b.id)! };
    if (device === 'tablet' && !b.layout.tablet && same(p, b.layout.desktop)) continue;
    b.layout[device] = p;
  }
}

export function clampPlacement(p: Placement): Placement {
  const span = Math.min(12, Math.max(1, p.span));
  return { span, col: Math.min(13 - span, Math.max(1, p.col)), row: Math.max(1, p.row), rowSpan: Math.max(1, p.rowSpan) };
}

export function placeBlock(section: Section, id: string, device: Device, placement: Placement) {
  const placements = effectivePlacements(section.blocks, device);
  placements.set(id, clampPlacement(placement));
  store(section, device, resolveCollisions(placements, id));
}

export const nextRow = (section: Section, device: Device = 'desktop') => 1 + Math.max(0, ...[...effectivePlacements(section.blocks, device).values()].map((p) => p.row + p.rowSpan - 1));

export function newBlock(type: string, placement: Placement): Block {
  return { id: newId(), type, props: structuredClone(getBlock(type)?.defaults ?? {}), style: {}, css: '', binding: null, layout: { desktop: placement } };
}

/** Ajoute un bloc à la position voulue, sinon dans un emplacement libre, sinon à la suite. */
export function insertBlock(content: Content, sectionId: string | null, type: string, device: Device, at?: Placement): string {
  let section = content.layout.sections.find((s) => s.id === sectionId) ?? content.layout.sections.at(-1);
  if (!section) {
    content.layout.sections.push(newSection());
    section = content.layout.sections[0];
  }
  const span = getBlock(type)?.defaultSpan ?? 12;
  const zone = freeZones(section, effectivePlacements(section.blocks, 'desktop'))[0];
  // La position visée n'a de sens que sur ordinateur; ailleurs le bloc suit la mise en page par défaut.
  const placement = (device === 'desktop' && at) || zone || { col: 1, span, row: nextRow(section), rowSpan: 1 };
  const block = newBlock(type, clampPlacement(placement));
  section.blocks.push(block);
  placeBlock(section, block.id, 'desktop', block.layout.desktop);
  return block.id;
}

export function moveBlock(content: Content, id: string, toSectionId: string, device: Device, placement: Placement) {
  const found = findBlock(content, id);
  const target = content.layout.sections.find((s) => s.id === toSectionId);
  if (!found || !target) return;
  if (found.section.id === target.id) return placeBlock(target, id, device, placement);
  const block = structuredClone(plain(found.block));
  found.section.blocks.splice(found.index, 1);
  block.layout = { desktop: clampPlacement(device === 'desktop' ? placement : { ...block.layout.desktop, row: nextRow(target) }) };
  target.blocks.push(block);
  placeBlock(target, id, 'desktop', block.layout.desktop);
}

/** Déplacement au clavier ou aux boutons. Vers le haut ou le bas, échange avec les blocs voisins. */
export function nudge(content: Content, id: string, device: Device, dir: 'up' | 'down' | 'left' | 'right') {
  const found = findBlock(content, id);
  if (!found) return;
  const placements = effectivePlacements(found.section.blocks, device);
  const p = placements.get(id)!;
  if (dir === 'left' || dir === 'right') return placeBlock(found.section, id, device, { ...p, col: p.col + (dir === 'left' ? -1 : 1) });
  if (dir === 'up') {
    if (p.row > 1) placeBlock(found.section, id, device, { ...p, row: p.row - 1 });
    return;
  }
  // Descendre : le bloc du dessous remonte à la place libérée.
  const target = { ...p, row: p.row + 1 };
  const below = [...placements].filter(([k, q]) => k !== id && overlaps(target, q));
  placements.set(id, target);
  for (const [k, q] of below) {
    const lifted = { ...q, row: p.row };
    if (q.row >= target.row && ![...placements].some(([o, r]) => o !== k && overlaps(lifted, r))) placements.set(k, lifted);
  }
  store(found.section, device, resolveCollisions(placements, id));
}

export function removeBlock(content: Content, id: string) {
  const found = findBlock(content, id);
  if (found) found.section.blocks.splice(found.index, 1);
}

const plain = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

export function duplicateBlock(content: Content, id: string): string | null {
  const found = findBlock(content, id);
  if (!found) return null;
  const copy = { ...plain(found.block), id: newId() };
  const d = found.block.layout.desktop;
  copy.layout = { desktop: { ...d, row: d.row + d.rowSpan } };
  found.section.blocks.push(copy);
  placeBlock(found.section, copy.id, 'desktop', copy.layout.desktop);
  return copy.id;
}

export function newSection(grid?: GridTemplate): Section {
  return { id: newId(), name: grid?.name ?? tr('Section'), zones: structuredClone(grid?.zones ?? []), width: 'contained', style: {}, blocks: [] };
}

export function duplicateSection(content: Content, id: string): string | null {
  const i = content.layout.sections.findIndex((s) => s.id === id);
  if (i < 0) return null;
  const copy = plain(content.layout.sections[i]);
  copy.id = newId();
  for (const b of copy.blocks) b.id = newId();
  content.layout.sections.splice(i + 1, 0, copy);
  return copy.id;
}

export type Target = { sectionId: string; placement: Placement } | null;

/**
 * Colle après la sélection : un bloc sous le bloc choisi, ou dans la section ou l'emplacement choisi; une section après
 * la section choisie. Sans sélection, à la fin. Un bloc modèle n'en contient pas un autre : `nested` les écarte.
 */
export function pasteClip(content: Content, clip: Clip, selection: { kind: 'block' | 'section'; id: string } | null, target: Target = null, nested = false): { kind: 'block' | 'section'; id: string } | null {
  const selected = selection?.kind === 'block' ? findBlock(content, selection.id) : null;
  const chosen = selected?.section ?? content.layout.sections.find((s) => s.id === selection?.id);
  const allowed = (b: Block) => !nested || b.type !== 'modele';

  if (clip.kind === 'section') {
    const section = freshSection(clip.section);
    section.blocks = section.blocks.filter(allowed);
    const at = chosen ? content.layout.sections.indexOf(chosen) + 1 : content.layout.sections.length;
    content.layout.sections.splice(at, 0, section);
    return { kind: 'section', id: section.id };
  }
  if (!allowed(clip.block)) return null;
  let section = chosen ?? content.layout.sections.at(-1);
  if (!section) {
    content.layout.sections.push(newSection());
    section = content.layout.sections[0];
  }
  const block = freshBlock(clip.block);
  const { span, rowSpan } = block.layout.desktop;
  const below = selected?.block.layout.desktop;
  const zone = target?.sectionId === section.id ? target.placement : below ? null : freeZones(section, effectivePlacements(section.blocks, 'desktop'))[0];
  const placement = zone ?? { span, rowSpan, col: below?.col ?? 1, row: below ? below.row + below.rowSpan : nextRow(section) };
  // Les dispositions propres à la tablette et au mobile valaient pour la page d'origine.
  block.layout = { desktop: clampPlacement(placement) };
  section.blocks.push(block);
  placeBlock(section, block.id, 'desktop', block.layout.desktop);
  return { kind: 'block', id: block.id };
}

export function moveSection(content: Content, id: string, by: number) {
  const list = content.layout.sections;
  const i = list.findIndex((s) => s.id === id);
  if (i < 0 || i + by < 0 || i + by >= list.length) return;
  list.splice(i + by, 0, ...list.splice(i, 1));
}
