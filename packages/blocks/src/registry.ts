import type { BlockDefinition } from './types';
import { title } from './title';
import { menu } from './menu';
import { paragraph } from './paragraph';
import { image } from './image';
import { separator } from './separator';
import { indexBlock } from './index-block';
import { footer } from './footer';
import { form } from './form';
import { articles } from './articles';
import { datalist } from './datalist';

/** Blocs disponibles, dans l'ordre de la palette. Pour en ajouter un : créer son dossier, puis l'inscrire ici. */
export const BLOCKS: BlockDefinition[] = [title, menu, paragraph, image, separator, indexBlock, footer, form, articles, datalist];

const byType = new Map(BLOCKS.map((b) => [b.type, b]));
export const getBlock = (type: string) => byType.get(type);
