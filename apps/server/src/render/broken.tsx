import { renderToStaticMarkup } from 'react-dom/server';
import { BlockContent, getBlock, type RenderContext } from '@ologic/blocks';
import type { Block, Layout } from '@ologic/shared';

export interface BrokenBlock { block: Block; error: unknown }

/** Affiche chaque bloc seul et rend ceux qui échouent, blocs modèles compris. */
export function brokenBlocks(layouts: Layout[], ctx: RenderContext): BrokenBlock[] {
  return layouts.flatMap((l) =>
    l.sections.flatMap((s) =>
      s.blocks.flatMap((block): BrokenBlock[] => {
        if (block.inner) return brokenBlocks([block.inner], ctx);
        try {
          // Comme sur le site : ni message d'éditeur ni protection propre au navigateur.
          renderToStaticMarkup(<BlockContent block={block} ctx={ctx} />);
          // Un bloc daté peut aussi échouer avant l'affichage.
          const def = getBlock(block.type);
          def?.atDate?.({ ...(def.defaults as object), ...block.props }, ctx.today);
          return [];
        } catch (error) {
          return [{ block, error }];
        }
      }),
    ),
  );
}
