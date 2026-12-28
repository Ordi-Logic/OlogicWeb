// Versions publiées des pages et des articles.
import { newId, type Post } from '@ologic/shared';
import type { PostContent, RevisionDoc, Store } from './store';

const KEEP_REVISIONS = 50;

/** Ajoute une version et efface les plus anciennes au-delà de la limite. */
export async function keepRevision(store: Store, pageId: string, content: RevisionDoc['content'], publishedAt: string, by: string): Promise<void> {
  await store.revisions.insertOne({ _id: newId(), pageId, content, publishedAt, by });
  const old = await store.revisions.find({ pageId }, { projection: { _id: 1 } }).sort({ publishedAt: -1 }).skip(KEEP_REVISIONS).toArray();
  if (old.length) await store.revisions.deleteMany({ _id: { $in: old.map((r) => r._id) } });
}

/** Liste des versions, la plus récente d'abord, sans leur contenu. */
export const listRevisions = (store: Store, pageId: string) => store.revisions.find({ pageId }, { projection: { content: 0 } }).sort({ publishedAt: -1 }).toArray();

const postContent = ({ title, excerpt, cover, layout, html }: Post): PostContent => ({ title, excerpt, cover, layout, html });

/**
 * Après l'enregistrement d'un article. Un article publié avant l'arrivée des versions n'en a aucune : ce qui était en
 * ligne est d'abord gardé, pour ne pas être perdu à la première mise à jour.
 */
export async function keepPostRevision(store: Store, next: Post, prev: Post | null, userName: string): Promise<void> {
  if (prev?.status === 'published' && !(await store.revisions.findOne({ pageId: prev._id }, { projection: { _id: 1 } })))
    await keepRevision(store, prev._id, postContent(prev), prev.updatedAt, prev.author);
  if (next.status === 'published') await keepRevision(store, next._id, postContent(next), next.updatedAt, userName);
}
