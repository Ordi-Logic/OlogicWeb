// Blocs, grilles et réglages de thème avec leurs libellés dans la langue de l'administration.
import { BLOCKS as SOURCE, type BlockDefinition } from '@ologic/blocks';
import { FONTS as SOURCE_FONTS, GRID_TEMPLATES as SOURCE_GRIDS, THEME_PARTS as SOURCE_PARTS, type FontKey } from '@ologic/shared';
import { localize } from '@ologic/shared';
import { trx } from './i18n';

export const BLOCKS: BlockDefinition[] = localize(SOURCE, trx);
export const getBlock = (type: string) => BLOCKS.find((b) => b.type === type);
export const GRID_TEMPLATES = localize(SOURCE_GRIDS, trx);
export const THEME_PARTS = localize(SOURCE_PARTS, trx);
export const FONTS = localize(SOURCE_FONTS, trx) as Record<FontKey, { label: string; stack: string }>;
