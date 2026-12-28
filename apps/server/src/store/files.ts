import { createHash, randomBytes } from 'node:crypto';
import { createReadStream, readFileSync } from 'node:fs';
import { mkdir, open, readdir, readFile, rename, rm, writeFile, type FileHandle } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { Writable } from 'node:stream';
import { isDeepStrictEqual } from 'node:util';
import { Query } from 'mingo';
import { BSON } from 'mongodb';
import { HttpError } from '../errors';
import { BUCKETS, CACHE_BUCKET, withCollections, type Bucket, type Collection, type Cursor, type Doc, type Filter, type FindOptions, type Sort, type Store, type StoredFile, type Update } from './types';

/*
 * Mode fichiers : un dossier par collection, un fichier JSON par document. Les documents sont chargés en mémoire à
 * l'ouverture ; chaque écriture passe d'abord par le disque. Un seul processus peut utiliser un dossier à la fois.
 */

const { EJSON, ObjectId } = BSON;
const NAME_RE = /^[A-Za-z][A-Za-z0-9_.-]{0,100}$/;
/** Équivalents des index uniques de MongoDB. */
const UNIQUE: Record<string, string[]> = { users: ['email'], pages: ['slug', 'lang'], posts: ['slug', 'lang'], categories: ['slug'] };
/** Collections listées même vides, comme dans MongoDB où leurs index les créent. */
const INDEXED = ['users', 'pages', 'posts', 'categories', 'entries', 'submissions', 'revisions', 'registrations', 'pollVotes'];
const PURGE_MS = 3600_000;

/** Copie un document sans ses champs `undefined`, comme le pilote MongoDB réglé avec `ignoreUndefined`. */
function copy<T>(v: T): T {
  if (Array.isArray(v)) return v.map(copy) as T;
  if (v instanceof Date) return new Date(v) as T;
  if (v === null || typeof v !== 'object' || (Object.getPrototypeOf(v) !== Object.prototype && Object.getPrototypeOf(v) !== null)) return v;
  return Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined).map(([k, x]) => [k, copy(x)])) as T;
}

const idKey = (id: unknown): string => EJSON.stringify({ id }, { relaxed: true });
/** Nom de fichier sûr : l'identifiant lui-même s'il est simple, sinon son empreinte. */
const fileName = (id: unknown): string => (typeof id === 'string' && /^[a-z0-9_][a-z0-9_-]{0,99}$/.test(id) ? id : `~${createHash('sha256').update(idKey(id)).digest('hex').slice(0, 40)}`);
const duplicate = (what: string) => Object.assign(new Error(`Valeur en double : ${what}`), { code: 11000 });
const isMissing = (e: unknown) => (e as NodeJS.ErrnoException).code === 'ENOENT';

const makeDir = (dir: string) => mkdir(dir, { recursive: true, mode: 0o700 });
const tmpName = (path: string) => `${path}.${randomBytes(6).toString('hex')}.tmp`;

/** Écriture atomique : un arrêt brutal laisse l'ancien contenu ou le nouveau, jamais un fichier tronqué. */
async function writeAtomic(path: string, content: string): Promise<void> {
  const tmp = tmpName(path);
  try {
    await writeFile(tmp, content, { mode: 0o600, flush: true });
    await rename(tmp, path);
  } catch (e) {
    await rm(tmp, { force: true });
    throw e;
  }
}

/** Exécute les tâches l'une après l'autre. */
function queue() {
  let tail: Promise<unknown> = Promise.resolve();
  return <T>(task: () => Promise<T>): Promise<T> => {
    const run = tail.then(task);
    tail = run.catch(() => undefined);
    return run;
  };
}

async function readDocs(dir: string): Promise<{ file: string; doc: Doc }[]> {
  let names: string[];
  try {
    names = await readdir(dir);
  } catch (e) {
    if (isMissing(e)) return [];
    throw e;
  }
  const out: { file: string; doc: Doc }[] = [];
  for (const name of names.sort()) {
    if (name.endsWith('.tmp')) await rm(join(dir, name), { force: true });
    if (!name.endsWith('.json')) continue;
    try {
      out.push({ file: name.slice(0, -5), doc: EJSON.parse(await readFile(join(dir, name), 'utf8'), { relaxed: true }) as Doc });
    } catch (e) {
      throw new Error(`Fichier illisible : ${join(dir, name)} (${e instanceof Error ? e.message : String(e)})`, { cause: e });
    }
  }
  return out;
}

const matcher = (filter: Filter) => new Query(filter, { scriptEnabled: false });

/** Curseur paresseux : la requête n'est évaluée qu'à la lecture. */
function cursor<T>(source: () => Doc[], filter: Filter, options: FindOptions = {}): Cursor<T> {
  let order: Sort | undefined;
  let skipped = 0;
  let max = 0;
  let locale: string | undefined;
  const run = (): T[] => {
    let found = new Query(filter, { scriptEnabled: false, ...(locale ? { collation: { locale } } : {}) }).find<Doc>(source());
    if (order) found = found.sort(order);
    if (skipped) found = found.skip(skipped);
    if (max) found = found.limit(max);
    // La projection vient après le tri, qui peut porter sur un champ non retourné.
    // Copier d'abord : la projection de mingo modifie les objets imbriqués, ici ceux de la mémoire.
    const docs = copy(found.all() as Doc[]);
    return (options.projection ? new Query({}).find(docs, options.projection).all() : docs) as T[];
  };
  const self: Cursor<T> = {
    sort: (s) => ((order = s), self),
    skip: (n) => ((skipped = n), self),
    limit: (n) => ((max = n), self),
    collation: (c) => ((locale = c.locale), self),
    toArray: async () => run(),
    hasNext: async () => run().length > 0,
    async *[Symbol.asyncIterator]() {
      yield* run();
    },
  };
  return self;
}

interface Entry { file: string; doc: Doc }

function collection(root: string, name: string, loaded: Entry[]): Collection<Doc> & { size: () => number } {
  const dir = join(root, name);
  const items = new Map<string, Entry>(loaded.map((e) => [idKey(e.doc._id), e]));
  const serial = queue();
  const unique = UNIQUE[name];
  let made = false;

  const all = () => [...items.values()].map((e) => e.doc);
  /** Documents visés par un filtre ; la recherche par identifiant ne parcourt pas la collection. */
  const candidates = (filter: Filter): Doc[] => {
    const id = filter._id;
    if (id === undefined || (typeof id !== 'string' && !(id instanceof ObjectId))) return all();
    const hit = items.get(idKey(id));
    return hit ? [hit.doc] : [];
  };
  const matching = (filter: Filter) => {
    const query = matcher(filter);
    return candidates(filter).filter((d) => query.test(d));
  };

  /** À appeler dans la file d'écriture : vérifie l'unicité, écrit le fichier puis met la mémoire à jour. */
  async function save(doc: Doc, isNew: boolean): Promise<Doc> {
    const key = idKey(doc._id);
    if (isNew && items.has(key)) throw duplicate('_id');
    // Comme un index unique de MongoDB : un champ absent vaut `null`.
    const same = (d: Doc) => unique!.every((field) => isDeepStrictEqual(d[field] ?? null, doc[field] ?? null));
    if (unique && doc[unique[0]] !== undefined && all().some((d) => idKey(d._id) !== key && same(d))) throw duplicate(unique.join(', '));
    if (!made) {
      await makeDir(dir);
      made = true;
    }
    const file = items.get(key)?.file ?? fileName(doc._id);
    await writeAtomic(join(dir, `${file}.json`), EJSON.stringify(doc, undefined, 2, { relaxed: true }));
    items.set(key, { file, doc });
    return doc;
  }

  async function remove(doc: Doc) {
    const key = idKey(doc._id);
    await rm(join(dir, `${items.get(key)!.file}.json`), { force: true });
    items.delete(key);
  }

  function apply(doc: Doc, update: Update<Doc>, inserting: boolean): Doc {
    const unknown = Object.keys(update).find((k) => !['$set', '$setOnInsert', '$inc'].includes(k));
    if (unknown) throw new Error(`Opérateur de mise à jour non pris en charge : ${unknown}`);
    const next: Doc = { ...doc, ...copy(update.$set), ...(inserting ? copy(update.$setOnInsert) : {}) };
    for (const [k, n] of Object.entries(update.$inc ?? {})) next[k] = Number(next[k] ?? 0) + n;
    if (!inserting && !isDeepStrictEqual(next._id, doc._id)) throw new Error('L’identifiant d’un document ne peut pas changer');
    return next;
  }
  /** Document créé par un `upsert` : les égalités du filtre en forment la base. */
  const seedOf = (filter: Filter): Doc => Object.fromEntries(Object.entries(filter).filter(([k, v]) => !k.startsWith('$') && !(v && Object.getPrototypeOf(v) === Object.prototype)));
  const withId = (doc: Doc): Doc => (doc._id === undefined ? { _id: new ObjectId(), ...doc } : doc);

  return {
    size: () => items.size,
    find: (filter = {}, options) => cursor<Doc>(() => candidates(filter), filter, options),
    findOne: async (filter = {}, options) => (await cursor<Doc>(() => candidates(filter), filter, options).limit(1).toArray())[0] ?? null,
    insertOne: (doc) => {
      const value = withId(copy(doc));
      return serial(() => save(value, true));
    },
    replaceOne: (filter, doc, options) => {
      const value = copy(doc);
      return serial(async () => {
        const [prev] = matching(filter);
        if (prev) {
          if (value._id !== undefined && !isDeepStrictEqual(value._id, prev._id)) throw new Error('L’identifiant d’un document ne peut pas changer');
          await save({ ...value, _id: prev._id }, false);
        } else if (options?.upsert) await save(withId({ ...seedOf(filter), ...value }), true);
        return { matchedCount: prev ? 1 : 0 };
      });
    },
    updateOne: (filter, update, options) =>
      serial(async () => {
        const [prev] = matching(filter);
        if (prev) {
          const next = apply(prev, update, false);
          if (!isDeepStrictEqual(next, prev)) await save(next, false);
        } else if (options?.upsert) await save(withId(apply(seedOf(filter), update, true)), true);
      }),
    findOneAndUpdate: (filter, update) =>
      serial(async () => {
        const [prev] = matching(filter);
        return prev ? copy(await save(apply(prev, update, false), false)) : null;
      }),
    deleteOne: (filter) =>
      serial(async () => {
        const [doc] = matching(filter);
        if (doc) await remove(doc);
        return { deletedCount: doc ? 1 : 0 };
      }),
    deleteMany: (filter) =>
      serial(async () => {
        const docs = matching(filter);
        for (const d of docs) await remove(d);
        return { deletedCount: docs.length };
      }),
    countDocuments: async (filter = {}, options) => Math.min(matching(filter).length, options?.limit ?? Infinity),
    estimatedDocumentCount: async () => items.size,
  };
}

async function bucket(root: string, name: string): Promise<Bucket> {
  const dir = join(root, name);
  await makeDir(dir);
  const loaded = await readDocs(dir);
  const items = new Map(loaded.map((e) => [e.doc._id as string, { file: e.file, doc: e.doc as unknown as StoredFile }]));
  const serial = queue();
  const path = (file: string, ext: 'bin' | 'json') => join(dir, `${file}.${ext}`);
  const saveMeta = async (file: string, doc: StoredFile) => {
    await writeAtomic(path(file, 'json'), EJSON.stringify(doc, undefined, 2, { relaxed: true }));
    items.set(doc._id, { file, doc });
  };
  const get = (id: string) => {
    const item = items.get(id);
    if (!item) throw new Error(`Fichier introuvable : ${id}`);
    return item;
  };

  return {
    find: (filter = {}) => cursor<StoredFile>(() => [...items.values()].map((i) => i.doc as unknown as Doc), filter),
    openUploadStreamWithId(id, filename, options) {
      const file = fileName(id);
      const tmp = tmpName(path(file, 'bin'));
      let handle: FileHandle;
      let length = 0;
      return new Writable({
        construct(done) {
          open(tmp, 'wx', 0o600).then((h) => ((handle = h), done()), done);
        },
        write(chunk: Buffer, _encoding, done) {
          length += chunk.length;
          handle.writeFile(chunk).then(() => done(), done);
        },
        final(done) {
          serial(async () => {
            if (items.has(id)) throw duplicate('_id');
            await handle.sync();
            await handle.close();
            await rename(tmp, path(file, 'bin'));
            await saveMeta(file, copy({ _id: id, filename, length, uploadDate: new Date(), metadata: options?.metadata }));
          }).then(() => done(), done);
        },
        destroy(error, done) {
          // Après un envoi réussi, le fichier temporaire a été renommé et la poignée fermée : il n'y a rien à faire.
          Promise.resolve(handle?.close()).then(() => rm(tmp, { force: true })).then(() => done(error), () => done(error));
        },
      });
    },
    openDownloadStream(id) {
      // Comme avec GridFS, un identifiant inconnu donne une erreur à la lecture du flux.
      return createReadStream(path(items.get(id)?.file ?? '~introuvable', 'bin'));
    },
    delete: (id) =>
      serial(async () => {
        const { file } = get(id);
        await rm(path(file, 'json'), { force: true });
        items.delete(id);
        await rm(path(file, 'bin'), { force: true });
      }),
    replace: (id, content, metadata) =>
      serial(async () => {
        const { file, doc } = get(id);
        const tmp = tmpName(path(file, 'bin'));
        const handle = await open(tmp, 'wx', 0o600);
        try {
          await handle.writeFile(content);
          await handle.sync();
        } finally {
          await handle.close();
        }
        // Le renommage est atomique : le fichier est l'ancien ou le nouveau, jamais un mélange.
        await rename(tmp, path(file, 'bin'));
        await saveMeta(file, copy({ ...doc, length: content.length, metadata: metadata ?? doc.metadata }));
      }),
    setUploadDate: (id, uploadDate) =>
      serial(async () => {
        const { file, doc } = get(id);
        await saveMeta(file, { ...doc, uploadDate });
      }),
  };
}

/** Dossiers ouverts par ce processus : le fichier de verrou ne permet pas de le savoir. */
const opened = new Set<string>();

/** Change à chaque démarrage de la machine : un numéro de processus d'avant ce démarrage ne compte plus. */
function bootId(): string {
  try {
    return readFileSync('/proc/sys/kernel/random/boot_id', 'utf8').trim();
  } catch {
    return '';
  }
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM';
  }
}

async function lock(root: string): Promise<() => Promise<void>> {
  const path = join(root, '.lock');
  const busy = (pid: number | string) => new Error(`Le dossier de données ${root} est déjà utilisé par un autre processus (${pid}). Arrêtez-le, ou supprimez ${path} s'il n'existe plus.`);
  if (opened.has(root)) throw busy(process.pid);
  opened.add(root);
  try {
    for (let attempt = 0; ; attempt++) {
      try {
        await writeFile(path, `${process.pid}\n${bootId()}\n`, { flag: 'wx', mode: 0o600 });
        break;
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
        const [pid, boot] = (await readFile(path, 'utf8')).split('\n');
        if (attempt || (boot === bootId() && Number(pid) !== process.pid && Number(pid) > 0 && alive(Number(pid)))) throw busy(pid);
        await rm(path, { force: true });
      }
    }
  } catch (e) {
    opened.delete(root);
    throw e;
  }
  return async () => {
    await rm(path, { force: true });
    opened.delete(root);
  };
}

export async function openFiles(dataDir: string): Promise<Store> {
  const root = resolve(dataDir);
  await makeDir(root);
  const release = await lock(root);
  try {
    const isBucket = (name: string) => name === CACHE_BUCKET || (BUCKETS as readonly string[]).includes(name);
    const collections = new Map<string, ReturnType<typeof collection>>();
    const existing = (await readdir(root, { withFileTypes: true })).filter((d) => d.isDirectory() && NAME_RE.test(d.name) && !isBucket(d.name));
    for (const { name } of existing) collections.set(name, collection(root, name, await readDocs(join(root, name))));

    const get = (name: string) => {
      if (!NAME_RE.test(name) || isBucket(name)) throw new HttpError(400, `Nom de collection réservé ou invalide : ${name}`);
      let c = collections.get(name);
      if (!c) collections.set(name, (c = collection(root, name, [])));
      return c;
    };
    const purge = () => get('sessions').deleteMany({ expiresAt: { $lte: new Date() } });
    await purge();
    const timer = setInterval(() => void purge().catch(() => undefined), PURGE_MS).unref();

    return withCollections({
      kind: 'files',
      location: `fichiers dans ${root}`,
      collection: <T extends object>(name: string) => get(name) as unknown as Collection<T>,
      listCollections: async () => [...new Set([...INDEXED, ...[...collections].filter(([, c]) => c.size() > 0).map(([name]) => name)])],
      close: async () => {
        clearInterval(timer);
        await release();
      },
      media: await bucket(root, 'media'),
      backups: await bucket(root, 'backups'),
      variants: await bucket(root, CACHE_BUCKET),
    });
  } catch (e) {
    await release();
    throw e;
  }
}
