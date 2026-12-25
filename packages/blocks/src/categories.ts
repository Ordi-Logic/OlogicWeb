import type { CategoryRef, RenderContext } from './types';

export const categoryHref = (c: Pick<CategoryRef, 'slug'>) => `/categories/${c.slug}`;

/** Articles d'une catégorie et de ses sous-catégories; `wanted` est un identifiant ou, pour les anciens blocs, un nom. */
export function postsIn(ctx: Pick<RenderContext, 'posts' | 'categories'>, wanted: string) {
  const found = ctx.categories.find((c) => c._id === wanted) ?? ctx.categories.find((c) => c.name === wanted);
  if (!found) return [];
  const ids = new Set([found._id, ...ctx.categories.filter((c) => c.parentId === found._id).map((c) => c._id)]);
  return ctx.posts.filter((p) => p.categories.some((id) => ids.has(id)));
}
