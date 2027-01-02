import { dropOrphans, type Block, type Layout } from '@ologic/shared';
import { getBlock } from './registry';

/**
 * La mise en page telle qu'elle se présente ce jour-là : les blocs hors période et les éléments périmés sont retirés,
 * avec les sections et les blocs modèles que cela vide. Rien n'en doit parvenir au visiteur ni à la recherche.
 */
export function currentLayout(layout: Layout, today: string): Layout {
  const current = (block: Block): Block[] => {
    if (block.inner) {
      const inner = currentLayout(block.inner, today);
      return !inner.sections.length && block.inner.sections.length ? [] : [{ ...block, inner }];
    }
    const def = getBlock(block.type);
    if (!def?.atDate) return [block];
    try {
      const props = def.atDate({ ...(def.defaults as object), ...block.props }, today) as Block['props'] | null;
      return props ? [{ ...block, props }] : [];
    } catch {
      // Période illisible : le bloc est retiré, et la page Vérification le signale.
      return [];
    }
  };
  return {
    sections: layout.sections.flatMap((section) => {
      // Un bloc Onglets retiré emporte son contenu.
      const blocks = dropOrphans(section.blocks.flatMap(current));
      return !blocks.length && section.blocks.length ? [] : [{ ...section, blocks }];
    }),
  };
}
