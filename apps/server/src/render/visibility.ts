import { allBlocks, dayIn, type Content, type Layout, type Page, type Settings } from '@ologic/shared';
import type { Filter } from '../store/types';

/** Les articles que le public peut lire aujourd'hui : publiés et dans leur fenêtre de mise en ligne. */
export function onlinePosts({ timeZone }: Pick<Settings, 'timeZone'>): Filter {
  const today = dayIn(timeZone);
  // `$not` et `null` couvrent aussi les articles enregistrés sans ces champs.
  return { status: 'published', startDate: { $not: { $gt: today } }, $or: [{ endDate: { $in: [null, ''] } }, { endDate: { $gte: today } }] };
}

/** Retire ce qui est réservé aux membres, avant tout calcul : rien n'en doit parvenir à un visiteur anonyme. */
export const publicLayout = (layout: Layout): Layout => ({
  sections: layout.sections.filter((s) => s.visibility !== 'members').map((s) => ({ ...s, blocks: s.blocks.filter((b) => b.visibility !== 'members').map((b) => (b.inner ? { ...b, inner: publicLayout(b.inner) } : b)) })),
});
export const publicContent = <C extends Content | null>(content: C): C => content && { ...content, layout: publicLayout(content.layout) };

const hasForm = (layout: Layout, formId: string) => allBlocks(layout).some((b) => b.type === 'form' && b.props.formId === formId);

/**
 * Vrai si le formulaire n'est publié que dans du contenu réservé. Les mises en page reçues sont déjà dépliées;
 * `open` contient celles des articles en ligne, qui ne sont jamais réservés.
 */
export function isReservedForm(pages: Page[], open: Layout[], formId: string): boolean {
  if (open.some((l) => hasForm(publicLayout(l), formId))) return false;
  const shown = pages.filter((p) => p.published && hasForm(p.published.layout, formId));
  return shown.length > 0 && shown.every((p) => (p.kind === 'page' && p.published!.visibility === 'members') || !hasForm(publicLayout(p.published!.layout), formId));
}
