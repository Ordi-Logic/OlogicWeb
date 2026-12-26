// Traductions des pages, articles, menus et blocs modèles : des documents à part, liés à leur original.
import type { FastifyInstance } from 'fastify';
import { newId, secondLang, type Lang } from '@ologic/shared';
import { HttpError, notFound } from './errors';
import { getSettings } from './render/context';
import type { Store } from './store';
import { cloneContent } from './templates';
import { numberedSlug } from './trash';

export const LINKED = ['pages', 'posts', 'menus', 'blockTemplates'] as const;
export type Linked = (typeof LINKED)[number];
export const isLinked = (name: string): name is Linked => (LINKED as readonly string[]).includes(name);

type LinkedDoc = { _id: string; lang?: Lang; translationOf?: string } & Record<string, unknown>;
const col = (store: Store, name: Linked) => store.collection<LinkedDoc>(name);

export async function assertNoTranslation(store: Store, name: Linked, id: string): Promise<void> {
  if (await col(store, name).findOne({ translationOf: id }, { projection: { _id: 1 } })) throw new HttpError(409, 'Supprimez d’abord la traduction');
}

export async function hasTranslations(store: Store): Promise<boolean> {
  const found = await Promise.all(LINKED.map((name) => col(store, name).findOne({ translationOf: { $exists: true } }, { projection: { _id: 1 } })));
  return found.some(Boolean);
}

export function registerTranslations(app: FastifyInstance, store: Store) {
  /** Crée la traduction d'un original, en copie non publiée; rend celle qui existe déjà. */
  app.post<{ Params: { collection: string; id: string } }>('/api/translate/:collection/:id', { config: { access: 'ecriture' } }, async (req) => {
    const { collection, id } = req.params;
    if (!isLinked(collection)) throw notFound();
    const lang = secondLang(await getSettings(store));
    if (!lang) throw new HttpError(409, 'Activez d’abord le site bilingue dans les réglages');
    const source = await col(store, collection).findOne({ _id: id });
    if (!source) throw notFound();
    if (source.translationOf) throw new HttpError(400, 'Ce document est déjà une traduction');
    const existing = await col(store, collection).findOne({ translationOf: id, lang });
    if (existing) return existing;

    const now = new Date().toISOString();
    const copy: LinkedDoc = { ...source, _id: newId(), lang, translationOf: id, createdAt: now, updatedAt: now };
    if (collection === 'pages') {
      const page = (await store.pages.findOne({ _id: id }))!;
      // Une même adresse peut servir dans les deux langues; l'en-tête et le pied gardent la leur.
      const slug = page.kind === 'page' ? await numberedSlug(store.pages, page.slug, '', lang) : page.slug;
      Object.assign(copy, { slug, draft: cloneContent(page.draft), published: null, publishedAt: null, version: 1, updatedBy: req.user!.name });
    } else if (collection === 'posts') {
      const post = (await store.posts.findOne({ _id: id }))!;
      Object.assign(copy, { slug: await numberedSlug(store.posts, post.slug, '', lang), status: 'draft', publishedAt: null });
    } else copy.name = `${String(source.name)} (${lang.toUpperCase()})`;
    await col(store, collection).insertOne(copy);
    return copy;
  });
}
