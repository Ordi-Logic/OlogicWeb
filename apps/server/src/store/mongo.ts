import { pipeline } from 'node:stream/promises';
import { GridFSBucket, MongoClient, type Db } from 'mongodb';
import { BUCKETS, withCollections, type Bucket, type Collection, type Store } from './types';

/** Suffixe de la copie gardée pendant un remplacement. */
const SPARE = '-remplacement';

/** Un arrêt au milieu d'un remplacement peut ne laisser que la copie : le fichier est reconstruit sous son identifiant. */
async function recover(db: Db, name: string): Promise<void> {
  const b = new GridFSBucket(db, { bucketName: name });
  for (const spare of await b.find({ _id: { $regex: `${SPARE}$` } as never }).toArray()) {
    const id = String(spare._id).slice(0, -SPARE.length);
    // Si l'original est là, la copie est un simple reste.
    if (!(await b.find({ _id: id as never }).hasNext())) {
      // Des morceaux de l'original, écrit à moitié, bloqueraient la réécriture.
      await db.collection(`${name}.chunks`).deleteMany({ files_id: id as never });
      await pipeline(b.openDownloadStream(spare._id), b.openUploadStreamWithId(id as never, spare.filename, { metadata: spare.metadata }));
    }
    await b.delete(spare._id);
  }
}

/** Les méthodes du pilote utilisées par le CMS ont la forme décrite dans `types.ts`. */
const bucket = (db: Db, name: string): Bucket => {
  const b = new GridFSBucket(db, { bucketName: name });
  const write = (id: string, filename: string, content: Buffer, metadata?: Record<string, unknown>) =>
    new Promise<void>((resolve, reject) => {
      const up = b.openUploadStreamWithId(id as never, filename, { metadata });
      up.on('finish', () => resolve()).on('error', reject);
      up.end(content);
    });
  const setUploadDate = async (id: string, uploadDate: Date) => void (await db.collection(`${name}.files`).updateOne({ _id: id as never }, { $set: { uploadDate } }));
  return {
    find: (filter) => b.find(filter) as unknown as ReturnType<Bucket['find']>,
    openUploadStreamWithId: (id, filename, options) => b.openUploadStreamWithId(id as never, filename, options),
    openDownloadStream: (id) => b.openDownloadStream(id as never),
    delete: (id) => b.delete(id as never),
    setUploadDate,
    update: async (id, { filename, metadata }) => {
      const set = { ...(filename !== undefined && { filename }), ...(metadata !== undefined && { metadata }) };
      const { matchedCount } = await db.collection(`${name}.files`).updateOne({ _id: id as never }, { $set: set });
      if (!matchedCount) throw new Error(`Fichier introuvable : ${id}`);
    },
    // GridFS ne sait pas remplacer : une copie du nouveau contenu reste visible tant que le fichier n'est pas réécrit.
    replace: async (id, content, metadata) => {
      const [file] = await b.find({ _id: id as never }).toArray();
      if (!file) throw new Error(`Fichier introuvable : ${id}`);
      const spare = `${id}${SPARE}`;
      await b.delete(spare as never).catch(() => undefined);
      await write(spare, file.filename, content, metadata ?? file.metadata);
      await b.delete(id as never);
      await write(id, file.filename, content, metadata ?? file.metadata);
      await setUploadDate(id, file.uploadDate);
      await b.delete(spare as never);
    },
  };
};

export async function openMongo(uri: string, dbName?: string): Promise<Store> {
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 8000, ignoreUndefined: true });
  await client.connect();
  // Sans nom dans l'URI, le pilote utiliserait « test » : on préfère un nom explicite.
  const fromUri = /^mongodb(?:\+srv)?:\/\/[^/]+\/([^?]+)/.exec(uri)?.[1];
  const db = client.db(dbName ?? (fromUri ? decodeURIComponent(fromUri) : 'ologicweb'));
  const store = withCollections({
    kind: 'mongo',
    location: `base MongoDB « ${db.databaseName} »`,
    collection: <T extends object>(name: string) => db.collection(name) as unknown as Collection<T>,
    listCollections: async () => (await db.listCollections({}, { nameOnly: true }).toArray()).map((c) => c.name),
    close: () => client.close(),
    media: bucket(db, 'media'),
    backups: bucket(db, 'backups'),
    variants: bucket(db, 'variants'),
    shopFiles: bucket(db, 'shopFiles'),
  });
  await Promise.all(BUCKETS.map((name) => recover(db, name)));
  await Promise.all([
    db.collection('users').createIndex({ email: 1 }, { unique: true }),
    db.collection('sessions').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    // Une même adresse peut servir dans les deux langues : l'ancien index sur elle seule est retiré.
    ...['pages', 'posts'].map(async (name) => {
      await db.collection(name).dropIndex('slug_1').catch(() => undefined);
      await db.collection(name).createIndex({ slug: 1, lang: 1 }, { unique: true });
    }),
    db.collection('categories').createIndex({ slug: 1 }, { unique: true }),
    db.collection('posts').createIndex({ status: 1, publishedAt: -1 }),
    db.collection('entries').createIndex({ typeId: 1 }),
    db.collection('submissions').createIndex({ formId: 1, createdAt: -1 }),
    db.collection('pollVotes').createIndex({ pollId: 1, createdAt: 1 }),
    db.collection('comments').createIndex({ postId: 1, status: 1, createdAt: 1 }),
    db.collection('revisions').createIndex({ pageId: 1, publishedAt: -1 }),
    db.collection('registrations').createIndex({ activityId: 1, createdAt: 1 }),
    db.collection('stats').createIndex({ day: 1 }),
    db.collection('products').createIndex({ slug: 1 }, { unique: true }),
    db.collection('promos').createIndex({ code: 1 }, { unique: true }),
    db.collection('orders').createIndex({ createdAt: -1 }),
    db.collection('orders').createIndex({ tokens: 1 }),
    db.collection('aiChats').createIndex({ userId: 1, updatedAt: -1 }),
  ]);
  return store;
}
