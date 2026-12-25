import type { Block, Device, Placement, Section } from './schema/layout';
import grids from '../../../templates/grids.json';

export interface GridTemplate {
  id: string;
  name: string;
  zones: Placement[];
}
export const GRID_TEMPLATES: GridTemplate[] = grids;

const byPosition = (a: Placement, b: Placement) => a.row - b.row || a.col - b.col;

/** Blocs dans l'ordre de lecture (ordinateur) : c'est aussi l'ordre du HTML et de l'empilement mobile. */
export const readingOrder = (blocks: Block[]) => [...blocks].sort((a, b) => byPosition(a.layout.desktop, b.layout.desktop));

/** Position de chaque bloc pour un écran : tablette suit l'ordinateur, mobile empile en pleine largeur par défaut. */
export function effectivePlacements(blocks: Block[], device: Device): Map<string, Placement> {
  const out = new Map<string, Placement>();
  if (device !== 'mobile') {
    for (const b of blocks) out.set(b.id, (device === 'tablet' && b.layout.tablet) || b.layout.desktop);
    return out;
  }
  let next = 1 + Math.max(0, ...blocks.map((b) => (b.layout.mobile ? b.layout.mobile.row + b.layout.mobile.rowSpan - 1 : 0)));
  for (const b of readingOrder(blocks)) out.set(b.id, b.layout.mobile ?? { col: 1, span: 12, row: next++, rowSpan: 1 });
  return out;
}

export const overlaps = (a: Placement, b: Placement) =>
  a.col < b.col + b.span && b.col < a.col + a.span && a.row < b.row + b.rowSpan && b.row < a.row + a.rowSpan;

/** Pousse vers le bas les blocs que `fixedId` recouvre, en cascade. */
export function resolveCollisions(placements: Map<string, Placement>, fixedId: string): Map<string, Placement> {
  const fixed = placements.get(fixedId);
  if (!fixed) return placements;
  const settled: [string, Placement][] = [[fixedId, fixed]];
  const rest = [...placements].filter(([id]) => id !== fixedId).sort((a, b) => byPosition(a[1], b[1]));
  for (const [id, original] of rest) {
    let p = original;
    for (let hit; (hit = settled.find(([, s]) => overlaps(s, p))); ) p = { ...p, row: hit[1].row + hit[1].rowSpan };
    settled.push([id, p]);
  }
  return new Map(settled);
}

/** Retire les rangées vides pour ne pas accumuler d'espacement sur le site publié. */
export function compactRows(placements: Map<string, Placement>): Map<string, Placement> {
  const used = new Set<number>();
  for (const p of placements.values()) for (let r = p.row; r < p.row + p.rowSpan; r++) used.add(r);
  const order = [...used].sort((a, b) => a - b);
  const index = new Map(order.map((r, i) => [r, i + 1]));
  return new Map([...placements].map(([id, p]) => [id, { ...p, row: index.get(p.row)! }]));
}

/** Emplacements de la grille encore libres. */
export const freeZones = (section: Section, placements: Map<string, Placement>) =>
  section.zones.filter((z) => ![...placements.values()].some((p) => overlaps(z, p)));
