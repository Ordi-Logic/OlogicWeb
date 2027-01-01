import type { FastifyInstance } from 'fastify';
import type { Lang, TrashItem } from '@ologic/shared';
import type { Collection, Filter, Store, TrashDoc } from './store';
import { HttpError, notFound } from './errors';

export const TRASH_DAYS = 30;
const PURGE_MS = 3600_000;

type Trashed = TrashDoc extends infer T ? (T extends TrashDoc ? Pick<T, 'collection' | 'doc'> : never) : never;

/** Première adresse libre : `base`, puis `base-2`, `base-3`… */
export async function numberedSlug<T extends { _id: string; slug: string }>(col: Collection<T>, base: string, exceptId = '', lang: Lang | null = null): Promise<string> {
  for (let n = 1; ; n++) {
    const slug = n === 1 ? base : `${base}-${n}`;
    if (!(await col.findOne({ slug, lang, _id: { $ne: exceptId } } as Filter, { projection: { _id: 1 } }))) return slug;
  }
}

export async function toTrash(store: Store, item: Trashed, userName: string): Promise<void> {
  const _id = `${item.collection}:${item.doc._id}`;
  await store.trash.replaceOne({ _id }, { ...item, _id, deletedAt: new Date().toISOString(), by: userName }, { upsert: true });
}

/** Efface pour de bon, avec les versions et les commentaires. */
async function erase(store: Store, item: TrashDoc) {
  // Un import a pu recréer l'élément entre-temps : ses versions lui restent.
  const col = store.collection<{ _id: string }>(item.collection);
  if (!(await col.findOne({ _id: item.doc._id }, { projection: { _id: 1 } }))) {
    await store.revisions.deleteMany({ pageId: item.doc._id });
    await store.comments.deleteMany({ postId: item.doc._id });
  }
  await store.trash.deleteOne({ _id: item._id });
}

export async function purgeTrash(store: Store, now = Date.now()): Promise<void> {
  const limit = new Date(now - TRASH_DAYS * 24 * 3600_000).toISOString();
  for (const item of await store.trash.find({}, { projection: { collection: 1, deletedAt: 1, 'doc._id': 1 } }).toArray())
    if (item.deletedAt < limit) await erase(store, item);
}

async function restore(store: Store, item: TrashDoc) {
  const id = item.doc._id;
  const taken = new HttpError(409, 'Un élément avec le même identifiant existe déjà, sans doute importé depuis la suppression');
  const updatedAt = new Date().toISOString();
  const { translationOf, lang } = item.doc;
  if (translationOf) {
    const col = store.collection<{ _id: string; lang?: Lang; translationOf?: string }>(item.collection);
    if (!(await col.findOne({ _id: translationOf }))) throw new HttpError(409, 'Restaurez d’abord l’original');
    if (await col.findOne({ translationOf, lang })) throw new HttpError(409, 'Une autre traduction existe déjà');
  }
  // Rien n'est republié sans un geste volontaire : tout revient en brouillon.
  if (item.collection === 'pages') {
    if (await store.pages.findOne({ _id: id })) throw taken;
    const slug = await numberedSlug(store.pages, item.doc.slug, '', lang ?? null);
    await store.pages.insertOne({ ...item.doc, slug, published: null, publishedAt: null, version: item.doc.version + 1, updatedAt });
  } else {
    if (await store.posts.findOne({ _id: id })) throw taken;
    const slug = await numberedSlug(store.posts, item.doc.slug, '', lang ?? null);
    const known = new Set((await store.categories.find().toArray()).map((c) => c._id));
    await store.posts.insertOne({ ...item.doc, slug, status: 'draft', categories: (item.doc.categories ?? []).filter((c) => known.has(c)), updatedAt });
  }
  await store.trash.deleteOne({ _id: item._id });
}

const summary = ({ _id, collection, doc, deletedAt, by }: TrashDoc): TrashItem => ({
  _id, collection, deletedAt, by, slug: doc.slug, title: 'draft' in doc ? doc.draft.title : doc.title,
});

export async function registerTrash(app: FastifyInstance, store: Store) {
  const write = { config: { access: 'web' as const } };
  const find = async (id: string) => {
    const item = await store.trash.findOne({ _id: id });
    if (!item) throw notFound('Élément de la corbeille');
    return item;
  };
  type ById = { Params: { id: string } };

  app.get('/api/trash', { config: { access: 'lecture' } }, async () => (await store.trash.find().sort({ deletedAt: -1 }).toArray()).map(summary));
  app.post<ById>('/api/trash/:id/restore', write, async (req) => {
    await restore(store, await find(req.params.id));
    return { ok: true };
  });
  app.delete<ById>('/api/trash/:id', write, async (req) => {
    await erase(store, await find(req.params.id));
    return { ok: true };
  });
  app.delete('/api/trash', write, async () => {
    for (const item of await store.trash.find().toArray()) await erase(store, item);
    return { ok: true };
  });

  const purge = () => purgeTrash(store).catch((e: unknown) => app.log.warn(e, 'Purge de la corbeille impossible'));
  await purge();
  const timer = setInterval(() => void purge(), PURGE_MS).unref();
  app.addHook('onClose', async () => clearInterval(timer));
}
