import type { Content, Layout, Page } from '@ologic/shared';

/** Retire ce qui est réservé aux membres, avant tout calcul : rien n'en doit parvenir à un visiteur anonyme. */
export const publicLayout = (layout: Layout): Layout => ({
  sections: layout.sections.filter((s) => s.visibility !== 'members').map((s) => ({ ...s, blocks: s.blocks.filter((b) => b.visibility !== 'members') })),
});
export const publicContent = <C extends Content | null>(content: C): C => content && { ...content, layout: publicLayout(content.layout) };

const hasForm = (layout: Layout, formId: string) => layout.sections.some((s) => s.blocks.some((b) => b.type === 'form' && b.props.formId === formId));

/** Vrai si le formulaire n'est publié que dans du contenu réservé. */
export function isReservedForm(pages: Page[], formId: string): boolean {
  const shown = pages.filter((p) => p.published && hasForm(p.published.layout, formId));
  return shown.length > 0 && shown.every((p) => (p.kind === 'page' && p.published!.visibility === 'members') || !hasForm(publicLayout(p.published!.layout), formId));
}
