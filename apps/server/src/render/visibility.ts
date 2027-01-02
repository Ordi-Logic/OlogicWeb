import { allBlocks, dayIn, dropOrphans, type Content, type Layout, type Page, type Settings } from '@ologic/shared';
import type { Filter } from '../store/types';

/** Les articles que le public peut lire aujourd'hui : publiés et dans leur fenêtre de mise en ligne. */
export function onlinePosts({ timeZone }: Pick<Settings, 'timeZone'>): Filter {
  const today = dayIn(timeZone);
  // `$not` et `null` couvrent aussi les articles enregistrés sans ces champs.
  return { status: 'published', startDate: { $not: { $gt: today } }, $or: [{ endDate: { $in: [null, ''] } }, { endDate: { $gte: today } }] };
}

/** Retire ce qui est réservé aux membres, avant tout calcul : rien n'en doit parvenir à un visiteur anonyme. */
export const publicLayout = (layout: Layout): Layout => ({
  sections: layout.sections.filter((s) => s.visibility !== 'members').map((s) => ({ ...s, blocks: dropOrphans(s.blocks.filter((b) => b.visibility !== 'members')).map((b) => (b.inner ? { ...b, inner: publicLayout(b.inner) } : b)) })),
});
export const publicContent = <C extends Content | null>(content: C): C => content && { ...content, layout: publicLayout(content.layout) };

/** Blocs qui reçoivent des envois, avec la propriété qui désigne leur cible. */
const TARGETS = { form: 'formId', poll: 'pollId' } as const;
const has = (layout: Layout, type: keyof typeof TARGETS, id: string) => allBlocks(layout).some((b) => b.type === type && b.props[TARGETS[type]] === id);

/**
 * Vrai si le formulaire ou le sondage n'est publié que dans du contenu réservé. Les mises en page reçues sont déjà dépliées;
 * `open` contient celles des articles en ligne, qui ne sont jamais réservés.
 */
export function isReserved(pages: Page[], open: Layout[], type: keyof typeof TARGETS, id: string): boolean {
  if (open.some((l) => has(publicLayout(l), type, id))) return false;
  const shown = pages.filter((p) => p.published && has(p.published.layout, type, id));
  return shown.length > 0 && shown.every((p) => (p.kind === 'page' && p.published!.visibility === 'members') || !has(publicLayout(p.published!.layout), type, id));
}
