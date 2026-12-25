import { spawnSync } from 'node:child_process';
import { mkdtemp, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { BSON } from 'mongodb';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readFile } from '../../apps/server/src/routes/media';
import { openFiles, openMongo, type Store } from '../../apps/server/src/store';
import { migrate } from '../../apps/server/src/store/migrate';

let mongo: MongoMemoryServer;
let root: string;
let n = 0;
const newDir = () => join(root, `d${n++}`);
const newDb = () => openMongo(mongo.getUri(), `t${n++}`);

beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  root = await mkdtemp(join(tmpdir(), 'ologic-store-'));
});
afterAll(async () => {
  await mongo.stop();
  await rm(root, { recursive: true, force: true });
});

const upload = (store: Store, id: string, content: string) =>
  new Promise<void>((ok, fail) => {
    const up = store.media.openUploadStreamWithId(id, `${id}.png`, { metadata: { contentType: 'image/png' } });
    up.on('finish', () => ok()).on('error', fail);
    up.end(content);
  });

type Item = { _id: string; n?: number; name?: string; tags?: { k: string }[]; box?: { a: number; b: number }; at?: Date; gone?: string | null };

/** Le même scénario doit donner le même résultat avec les deux stockages. */
async function scenario(store: Store) {
  const c = store.collection<Item>('essais');
  await c.insertOne({ _id: 'b', n: 2, name: 'été', tags: [{ k: 'x' }], at: new Date('2026-01-02'), gone: undefined });
  await c.insertOne({ _id: 'a', n: 10, name: 'zéro', gone: null });
  await c.insertOne({ _id: 'c', name: 'Abc' });
  await c.updateOne({ _id: 'd' }, { $setOnInsert: { name: 'ajouté' } }, { upsert: true });
  await c.updateOne({ _id: 'd' }, { $setOnInsert: { name: 'ignoré' } }, { upsert: true });
  await c.replaceOne({ _id: 'e' }, { _id: 'e', n: 1 }, { upsert: true });
  await c.insertOne({ _id: 'f', n: 3, box: { a: 1, b: 2 } });
  const ids = async (p: Promise<Item[]>) => (await p).map((d) => d._id).join('');
  return {
    one: await c.findOne({ _id: 'b' }),
    missing: await c.findOne({ _id: 'zz' }),
    in: await ids(c.find({ _id: { $in: ['a', 'c'] } }).sort({ _id: 1 }).toArray()),
    ne: await ids(c.find({ gone: { $ne: null } }).toArray()),
    deep: await ids(c.find({ 'tags.k': 'x' }).toArray()),
    date: await ids(c.find({ at: { $gt: new Date('2026-01-01') } }).toArray()),
    regex: await ids(c.find({ name: { $regex: 'ab', $options: 'i' } }).toArray()),
    french: await ids(c.find({ name: { $ne: null } }).collation({ locale: 'fr' }).sort({ name: 1 }).toArray()),
    page: await ids(c.find().sort({ n: -1, _id: 1 }).skip(1).limit(2).toArray()),
    projected: await c.find({ _id: 'b' }, { projection: { name: 1 } }).toArray(),
    excluded: await c.find({ _id: 'b' }, { projection: { tags: 0, at: 0 } }).toArray(),
    nested: await c.find({ _id: 'f' }, { projection: { 'box.a': 0 } }).toArray(),
    untouched: await c.findOne({ _id: 'f' }),
    count: await c.countDocuments({ n: { $gt: 1 } }),
    capped: await c.countDocuments({}, { limit: 1 }),
    bumped: await c.findOneAndUpdate({ _id: 'a', n: 10 }, { $set: { name: 'neuf' }, $inc: { n: 1 } }, { returnDocument: 'after' }),
    stale: await c.findOneAndUpdate({ _id: 'a', n: 10 }, { $inc: { n: 1 } }, { returnDocument: 'after' }),
    deleted: (await c.deleteMany({ n: { $lt: 5 } })).deletedCount,
    none: (await c.deleteOne({ _id: 'zz' })).deletedCount,
    left: await ids(c.find().sort({ _id: 1 }).toArray()),
  };
}

describe('contrat du stockage', () => {
  it('donne les mêmes résultats avec MongoDB et avec les fichiers', async () => {
    const a = await newDb();
    const b = await openFiles(newDir());
    expect(await scenario(b)).toEqual(await scenario(a));
    await a.close();
    await b.close();
  });
});

describe('stockage en fichiers', () => {
  it('retrouve les documents et les fichiers après une réouverture', async () => {
    const dir = newDir();
    const id = new BSON.ObjectId();
    let store = await openFiles(dir);
    await store.collection('libre').insertOne({ _id: id, at: new Date('2026-03-04') });
    await store.collection('libre').insertOne({ _id: '../../dehors', ok: true });
    await upload(store, 'image-1', 'contenu');
    await store.close();

    store = await openFiles(dir);
    expect(await store.collection('libre').findOne({ _id: id })).toEqual({ _id: id, at: new Date('2026-03-04') });
    expect(await store.collection('libre').findOne({ _id: '../../dehors' })).toMatchObject({ ok: true });
    expect((await readdir(join(dir, 'libre'))).every((f) => /^~?[a-z0-9_-]+\.json$/.test(f))).toBe(true);
    expect((await readFile(store.media, 'image-1')).toString()).toBe('contenu');
    expect((await stat(join(dir, 'media', 'image-1.bin'))).mode & 0o777).toBe(0o600);
    await store.media.delete('image-1');
    expect(await readdir(join(dir, 'media'))).toEqual([]);
    await store.close();
  });

  it('refuse les doublons, comme les index uniques', async () => {
    const store = await openFiles(newDir());
    const user = (_id: string, email: string) => ({ _id, email, name: 'x', role: 'admin' as const, passwordHash: '', createdAt: '', lastLoginAt: null });
    await store.users.insertOne(user('1', 'a@test.ca'));
    await expect(store.users.insertOne(user('1', 'b@test.ca'))).rejects.toMatchObject({ code: 11000 });
    const results = await Promise.allSettled([store.users.insertOne(user('2', 'c@test.ca')), store.users.insertOne(user('3', 'c@test.ca'))]);
    expect(results.map((r) => r.status)).toEqual(['fulfilled', 'rejected']);
    await expect(store.users.updateOne({ _id: '2' }, { $set: { email: 'a@test.ca' } })).rejects.toMatchObject({ code: 11000 });
    expect((await store.users.findOne({ _id: '2' }))!.email).toBe('c@test.ca');
    await expect(upload(store, 'f', 'x').then(() => upload(store, 'f', 'y'))).rejects.toMatchObject({ code: 11000 });
    expect((await readFile(store.media, 'f')).toString()).toBe('x');
    await store.close();
  });

  it('ne laisse qu’un utilisateur à la fois sur un dossier', async () => {
    const dir = newDir();
    const store = await openFiles(dir);
    await expect(openFiles(dir)).rejects.toThrow('déjà utilisé');
    await store.close();
    // Verrou laissé par un processus disparu.
    const gone = spawnSync(process.execPath, ['-e', '']).pid;
    await writeFile(join(dir, '.lock'), `${gone}\n\n`);
    await (await openFiles(dir)).close();
  });

  it('supprime les sessions expirées à l’ouverture', async () => {
    const dir = newDir();
    let store = await openFiles(dir);
    await store.sessions.insertOne({ _id: 'vieille', userId: 'u', expiresAt: new Date(Date.now() - 1000) });
    await store.sessions.insertOne({ _id: 'valide', userId: 'u', expiresAt: new Date(Date.now() + 60_000) });
    await store.close();
    store = await openFiles(dir);
    expect((await store.sessions.find().toArray()).map((s) => s._id)).toEqual(['valide']);
    await store.close();
  });
});

describe('migration', () => {
  it('fait l’aller-retour sans rien perdre', async () => {
    const start = await newDb();
    const files = await openFiles(newDir());
    const end = await newDb();
    const id = new BSON.ObjectId();
    await start.users.insertOne({ _id: 'u', email: 'a@test.ca', name: 'Ada', role: 'admin', passwordHash: 'h', createdAt: '', lastLoginAt: null });
    await start.submissions.insertOne({ _id: 's', formId: 'f', values: { nom: 'Bob' }, page: '/', createdAt: '' });
    await start.sessions.insertOne({ _id: 'z', userId: 'u', expiresAt: new Date(Date.now() + 60_000) });
    await start.collection('libre').insertOne({ _id: id, at: new Date('2026-03-04') });
    await upload(start, 'image-1', 'contenu');
    await start.media.setUploadDate('image-1', new Date('2025-05-05'));

    const counts = { libre: 1, media: 1, submissions: 1, users: 1 };
    expect(await migrate(start, files)).toEqual(counts);
    await expect(migrate(start, files)).rejects.toThrow('--force');
    expect(await migrate(start, files, { force: true })).toEqual(counts);
    expect(await migrate(files, end)).toEqual(counts);

    for (const store of [files, end]) {
      for (const name of ['users', 'submissions', 'libre']) expect(await store.collection(name).find().toArray()).toEqual(await start.collection(name).find().toArray());
      const [file] = await store.media.find().toArray();
      expect(file).toMatchObject({ _id: 'image-1', length: 7, uploadDate: new Date('2025-05-05'), metadata: { contentType: 'image/png' } });
      expect((await readFile(store.media, 'image-1')).toString()).toBe('contenu');
      expect(await store.sessions.countDocuments()).toBe(0);
    }
    for (const store of [start, files, end]) await store.close();
  });

  it('refuse de remplacer un site par une source vide', async () => {
    const empty = await openFiles(newDir());
    const full = await newDb();
    await full.collection('libre').insertOne({ _id: '1' });
    await expect(migrate(empty, full, { force: true })).rejects.toThrow('source est vide');
    expect(await full.collection('libre').countDocuments()).toBe(1);
    await empty.close();
    await full.close();
  });
});
