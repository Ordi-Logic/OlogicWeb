import { pipeline } from 'node:stream/promises';
import { BUCKETS, type Store } from './types';

/** Les sessions, les défis anti-robot et les variantes d'images ne se copient pas ; les collections de GridFS sont copiées en tant que fichiers. */
const SKIPPED = /^(sessions|captchas|system\..*|(media|backups|variants|shopFiles)\.(files|chunks))$/;
const collectionsOf = async (store: Store) => (await store.listCollections()).filter((n) => !SKIPPED.test(n)).sort();

async function total(store: Store) {
  let n = 0;
  for (const name of await collectionsOf(store)) n += await store.collection(name).countDocuments();
  for (const name of BUCKETS) n += (await store[name].find().toArray()).length;
  return n;
}

/**
 * Copie toutes les données d'un stockage vers l'autre, identifiants compris. La source n'est pas modifiée.
 * La destination doit être vide ; avec `force`, son contenu est remplacé.
 */
export async function migrate(source: Store, dest: Store, { force = false } = {}): Promise<Record<string, number>> {
  const names = await collectionsOf(source);
  // Un nom refusé par la destination doit arrêter la copie avant toute écriture.
  for (const name of names) dest.collection(name);
  if (!(await total(source))) throw new Error(`Rien à copier : la source est vide (${source.location}). Vérifiez MONGODB_URI, MONGODB_DB, SQLITE_PATH et DATA_DIR.`);
  if (await total(dest)) {
    if (!force) throw new Error(`La destination contient déjà des données (${dest.location}). Ajoutez --force pour les remplacer.`);
    for (const name of await collectionsOf(dest)) await dest.collection(name).deleteMany({});
    for (const name of BUCKETS) for (const f of await dest[name].find().toArray()) await dest[name].delete(f._id);
  }
  await dest.sessions.deleteMany({});

  const counts: Record<string, number> = {};
  for (const name of names) {
    const target = dest.collection(name);
    let n = 0;
    for await (const doc of source.collection(name).find()) {
      await target.insertOne(doc);
      n++;
    }
    if (n) counts[name] = n;
  }
  for (const name of BUCKETS) {
    const files = await source[name].find().toArray();
    for (const f of files) {
      await pipeline(source[name].openDownloadStream(f._id), dest[name].openUploadStreamWithId(f._id, f.filename, { metadata: f.metadata }));
      await dest[name].setUploadDate(f._id, f.uploadDate);
    }
    if (files.length) counts[name] = files.length;
  }
  return counts;
}
