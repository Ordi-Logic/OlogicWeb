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
import { hero } from './hero';
import { accordion } from './accordion';
import { cards } from './cards';
import { video } from './video';
import { table } from './table';
import { carousel } from './carousel';
import { share } from './share';
import { login } from './login';
import { search } from './search';
import { modele } from './modele';
import { map } from './map';
import { downloads } from './downloads';
import { language } from './language';
import { announcement } from './announcement';
import { events } from './events';
import { activity } from './activity';
import { poll } from './poll';
import { goal } from './goal';
import { countdown } from './countdown';
import { sponsors } from './sponsors';
import { timeline } from './timeline';
import { products } from './products';

/** Blocs disponibles. La palette de l'éditeur les trie par libellé. Pour en ajouter un : créer son dossier, puis l'inscrire ici. */
export const BLOCKS: BlockDefinition[] = [title, hero, menu, paragraph, image, carousel, video, cards, accordion, downloads, map, separator, indexBlock, footer, share, login, search, language, form, articles, datalist, table, modele, announcement, events, activity, poll, goal, countdown, sponsors, timeline, products];

const byType = new Map(BLOCKS.map((b) => [b.type, b]));
export const getBlock = (type: string) => byType.get(type);
