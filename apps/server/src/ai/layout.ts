import { z } from 'zod';
import { getBlock } from '@ologic/blocks';
import { dropOrphans, grids, newId, sameParent, type Block, type Layout, type Section } from '@ologic/shared';

/* Forme simplifiée d'une mise en page pour l'IA : elle décrit des sections et des blocs, le serveur place le reste. */

export const zAiSections = z
  .array(
    z.object({
      id: z.string().optional().describe('Keep the id of an existing section to preserve its settings'),
      name: z.string().max(100).optional(),
      width: z.enum(['contained', 'full']).optional(),
      blocks: z
        .array(
          z.object({
            id: z.string().optional().describe('Keep the id of an existing block to preserve its style'),
            type: z.string().describe('Block type, see list_block_types'),
            props: z.record(z.string(), z.unknown()).default({}).describe('See get_block_type'),
            parent: z.object({ id: z.string(), tab: z.string() }).optional().describe('Puts the block inside a tab of a `tabs` block of the same section: id of that block, id of the tab in its props'),
            span: z.number().int().min(1).max(12).optional().describe('Width in a 12-column grid'),
          }),
        )
        .max(50),
    }),
  )
  .max(30);
export type AiSections = z.infer<typeof zAiSections>;

export const describeLayout = (layout: Layout) =>
  layout.sections.map((s) => ({ id: s.id, ...(s.name && { name: s.name }), width: s.width, blocks: s.blocks.map((b) => ({ id: b.id, type: b.type, props: b.props, ...(b.parent && { parent: b.parent }), span: b.layout.desktop.span })) }));

/** Place les blocs de gauche à droite, à partir de la rangée `row`. */
function flow(blocks: { block: Block; span: number }[], row: number): Block[] {
  let col = 1;
  return blocks.map(({ block, span }) => {
    if (col + span > 13) {
      col = 1;
      row++;
    }
    const placed = { ...block, layout: { desktop: { col, span, row: Math.min(row, 500), rowSpan: 1 } } };
    col += span;
    return placed;
  });
}

export function buildLayout(input: AiSections, previous?: Layout): Layout {
  const sections = new Map(previous?.sections.map((s) => [s.id, s]));
  const blocks = new Map(previous?.sections.flatMap((s) => s.blocks).map((b) => [b.id, b]));
  const taken = <V>(map: Map<string, V>, id: string | undefined) => {
    const found = id ? map.get(id) : undefined;
    // Un identifiant répété désigne une copie : elle en reçoit un nouveau.
    if (found) map.delete(id!);
    return found;
  };
  return {
    sections: input.map((s): Section => {
      const old = taken(sections, s.id);
      // Un bloc Onglets nouveau reçoit un identifiant : ses blocs le désignent par celui fourni.
      const renamed = new Map<string, string>();
      const items = s.blocks.map((b) => {
        const def = getBlock(b.type);
        if (!def) throw new Error(`Unknown block type: ${b.type}`);
        const prev = taken(blocks, b.id);
        const same = prev?.type === b.type ? prev : undefined;
        const block: Block = same
          ? { ...same, props: { ...same.props, ...b.props } }
          : { id: newId(), type: b.type, props: { ...structuredClone(def.defaults), ...b.props }, style: {}, css: '', binding: null, layout: { desktop: { col: 1, span: 12, row: 1, rowSpan: 1 } } };
        if (b.id) renamed.set(b.id, block.id);
        // La description fournit `parent` : sans lui, le bloc sort de son onglet.
        if (b.parent) block.parent = { ...b.parent };
        else delete block.parent;
        return { block, kept: same, span: b.span ?? same?.layout.desktop.span ?? def.defaultSpan };
      });
      for (const { block } of items) if (block.parent) block.parent = { ...block.parent, id: renamed.get(block.parent.id) ?? block.parent.id };
      // Chaque grille (la section, puis chaque onglet) se place à part.
      const placed = grids(items.map((i) => i.block)).flatMap((blocks) => {
        const group = items.filter((i) => blocks.includes(i.block));
        // Des blocs conservés dans le même ordre gardent leur place; les nouveaux s'ajoutent dessous.
        const kept = group.filter((i) => i.kept);
        const order = (old?.blocks ?? []).map((b) => b.id);
        const stable = kept.length > 0 && group.slice(0, kept.length).every((i) => i.kept && i.span === i.kept.layout.desktop.span && sameParent(i.kept.parent, i.block.parent)) && kept.every((i, n) => n === 0 || order.indexOf(kept[n - 1]!.block.id) < order.indexOf(i.block.id));
        return stable
          ? [...kept.map((i) => i.block), ...flow(group.slice(kept.length), Math.max(...kept.map((i) => i.block.layout.desktop.row + i.block.layout.desktop.rowSpan)))]
          : flow(group, 1);
      });
      if (dropOrphans(placed).length < placed.length) throw new Error('Invalid parent: id must be a `tabs` block of the same section, tab one of its tab ids, and tabs cannot be nested');
      return { id: old?.id ?? newId(), name: s.name ?? old?.name ?? '', zones: old?.zones ?? [], width: s.width ?? old?.width ?? 'contained', visibility: old?.visibility, collapse: old?.collapse, style: old?.style ?? {}, blocks: placed };
    }),
  };
}
