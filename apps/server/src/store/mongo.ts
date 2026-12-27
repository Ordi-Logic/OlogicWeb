import { GridFSBucket, MongoClient, type Db } from 'mongodb';
import { withCollections, type Bucket, type Collection, type Store } from './types';

/** Les méthodes du pilote utilisées par le CMS ont la forme décrite dans `types.ts`. */
const bucket = (db: Db, name: string): Bucket => {
  const b = new GridFSBucket(db, { bucketName: name });
  return {
    find: (filter) => b.find(filter) as unknown as ReturnType<Bucket['find']>,
    openUploadStreamWithId: (id, filename, options) => b.openUploadStreamWithId(id as never, filename, options),
    openDownloadStream: (id) => b.openDownloadStream(id as never),
    delete: (id) => b.delete(id as never),
    setUploadDate: async (id, uploadDate) => void (await db.collection(`${name}.files`).updateOne({ _id: id as never }, { $set: { uploadDate } })),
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
  });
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
    db.collection('revisions').createIndex({ pageId: 1, publishedAt: -1 }),
    db.collection('registrations').createIndex({ activityId: 1, createdAt: 1 }),
    db.collection('stats').createIndex({ day: 1 }),
  ]);
  return store;
}
