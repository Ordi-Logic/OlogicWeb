// Commentaires des articles : réception avec modération, et leur gestion dans l'administration.
import type { FastifyInstance } from 'fastify';
import { newId, type Comment, type ModeratedComment } from '@ologic/shared';
import { createLock, HttpError, notFound } from './errors';
import type { Store } from './store';

/** Au-delà, le formulaire public ne peut plus remplir le stockage. */
const MAX_PENDING = 500;

export const approvedComments = (store: Store, postId: string) => store.comments.find({ postId, status: 'approved' }).sort({ createdAt: 1 }).toArray();

// Une seule file : des envois simultanés ne dépassent pas le plafond.
const lock = createLock();

export function addComment(store: Store, comment: Omit<Comment, '_id' | 'status' | 'createdAt'>) {
  return lock(async () => {
    if ((await store.comments.countDocuments({ status: 'pending' })) >= MAX_PENDING) throw new HttpError(429, 'Trop de commentaires attendent une approbation. Réessayez plus tard.');
    await store.comments.insertOne({ ...comment, _id: newId(), status: 'pending', createdAt: new Date().toISOString() });
  });
}

export function registerComments(app: FastifyInstance, store: Store) {
  const staff = { config: { access: 'web' as const } };
  type ById = { Params: { id: string } };

  /** En attente d'abord, du plus récent au plus ancien. Ceux d'un article dans la corbeille reviennent avec lui. */
  app.get('/api/comments', staff, async (): Promise<ModeratedComment[]> => {
    const all = await store.comments.find().sort({ createdAt: -1 }).toArray();
    const posts = await store.posts.find({ _id: { $in: [...new Set(all.map((c) => c.postId))] } }, { projection: { title: 1, slug: 1, lang: 1 } }).toArray();
    const byId = new Map(posts.map((p) => [p._id, { title: p.title, slug: p.slug, lang: p.lang }]));
    const known = all.flatMap((c) => (byId.has(c.postId) ? [{ ...c, post: byId.get(c.postId)! }] : []));
    return [...known.filter((c) => c.status === 'pending'), ...known.filter((c) => c.status === 'approved')];
  });

  app.post<ById>('/api/comments/:id/approve', staff, async (req) => {
    const found = await store.comments.findOneAndUpdate({ _id: req.params.id }, { $set: { status: 'approved' } }, { returnDocument: 'after' });
    if (!found) throw notFound('Commentaire');
    return found;
  });

  app.delete<ById>('/api/comments/:id', staff, async (req) => {
    if (!(await store.comments.deleteOne({ _id: req.params.id })).deletedCount) throw notFound('Commentaire');
    return { ok: true };
  });
}
