import { isDeepStrictEqual } from 'node:util';
import { Query } from 'mingo';
import { BSON } from 'mongodb';
import { HttpError } from '../errors';
import { BUCKETS, CACHE_BUCKET, withCollections, type Collection, type Cursor, type Doc, type Filter, type FindOptions, type Sort, type Store, type Update } from './types';

/*
 * Commun aux modes fichiers et SQLite : les documents sont chargés en mémoire à l'ouverture et les requêtes y sont
 * évaluées ; chaque écriture passe d'abord par le disque. Un seul processus peut donc utiliser les données à la fois.
 */

const { EJSON, ObjectId } = BSON;
export const NAME_RE = /^[A-Za-z][A-Za-z0-9_.-]{0,100}$/;
/** Équivalents des index uniques de MongoDB. */
const UNIQUE: Record<string, string[]> = { users: ['email'], pages: ['slug', 'lang'], posts: ['slug', 'lang'], categories: ['slug'], products: ['slug'], promos: ['code'] };
/** Collections listées même vides, comme dans MongoDB où leurs index les créent. */
const INDEXED = ['users', 'pages', 'posts', 'categories', 'entries', 'submissions', 'revisions', 'registrations', 'pollVotes', 'comments', 'products', 'orders'];
const PURGE_MS = 3600_000;

export const isBucket = (name: string) => name === CACHE_BUCKET || (BUCKETS as readonly string[]).includes(name);

/** Écriture durable d'une collection ; `key` identifie le document. */
export interface Persist {
  put(doc: Doc, key: string): Promise<void>;
  remove(key: string): Promise<void>;
}

/** Copie un document sans ses champs `undefined`, comme le pilote MongoDB réglé avec `ignoreUndefined`. */
export function copy<T>(v: T): T {
  if (Array.isArray(v)) return v.map(copy) as T;
  if (v instanceof Date) return new Date(v) as T;
  if (v === null || typeof v !== 'object' || (Object.getPrototypeOf(v) !== Object.prototype && Object.getPrototypeOf(v) !== null)) return v;
  return Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined).map(([k, x]) => [k, copy(x)])) as T;
}

export const idKey = (id: unknown): string => EJSON.stringify({ id }, { relaxed: true });
export const duplicate = (what: string) => Object.assign(new Error(`Valeur en double : ${what}`), { code: 11000 });

/** Exécute les tâches l'une après l'autre. */
export function queue() {
  let tail: Promise<unknown> = Promise.resolve();
  return <T>(task: () => Promise<T>): Promise<T> => {
    const run = tail.then(task);
    tail = run.catch(() => undefined);
    return run;
  };
}

const matcher = (filter: Filter) => new Query(filter, { scriptEnabled: false });

/** Curseur paresseux : la requête n'est évaluée qu'à la lecture. */
export function cursor<T>(source: () => Doc[], filter: Filter, options: FindOptions = {}): Cursor<T> {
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

function collection(name: string, loaded: Doc[], persist: Persist): Collection<Doc> & { size: () => number } {
  const items = new Map<string, Doc>(loaded.map((d) => [idKey(d._id), d]));
  const serial = queue();
  const unique = UNIQUE[name];

  const all = () => [...items.values()];
  /** Documents visés par un filtre ; la recherche par identifiant ne parcourt pas la collection. */
  const candidates = (filter: Filter): Doc[] => {
    const id = filter._id;
    if (id === undefined || (typeof id !== 'string' && !(id instanceof ObjectId))) return all();
    const hit = items.get(idKey(id));
    return hit ? [hit] : [];
  };
  const matching = (filter: Filter) => {
    const query = matcher(filter);
    return candidates(filter).filter((d) => query.test(d));
  };

  /** À appeler dans la file d'écriture : vérifie l'unicité, enregistre le document puis met la mémoire à jour. */
  async function save(doc: Doc, isNew: boolean): Promise<Doc> {
    const key = idKey(doc._id);
    if (isNew && items.has(key)) throw duplicate('_id');
    // Comme un index unique de MongoDB : un champ absent vaut `null`.
    const same = (d: Doc) => unique!.every((field) => isDeepStrictEqual(d[field] ?? null, doc[field] ?? null));
    if (unique && doc[unique[0]] !== undefined && all().some((d) => idKey(d._id) !== key && same(d))) throw duplicate(unique.join(', '));
    await persist.put(doc, key);
    items.set(key, doc);
    return doc;
  }

  async function remove(doc: Doc) {
    const key = idKey(doc._id);
    await persist.remove(key);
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

type MemoryCore = Pick<Store, 'kind' | 'location' | 'close' | 'media' | 'backups' | 'variants' | 'shopFiles'> & {
  /** Documents déjà enregistrés, par collection, avec leur identifiant de document. */
  loaded: Map<string, Doc[]>;
  persist: (name: string) => Persist;
};

export async function memoryStore({ loaded, persist, close, ...core }: MemoryCore): Promise<Store> {
  const collections = new Map<string, ReturnType<typeof collection>>();
  for (const [name, docs] of loaded) collections.set(name, collection(name, docs, persist(name)));

  const get = (name: string) => {
    if (!NAME_RE.test(name) || isBucket(name)) throw new HttpError(400, `Nom de collection réservé ou invalide : ${name}`);
    let c = collections.get(name);
    if (!c) collections.set(name, (c = collection(name, [], persist(name))));
    return c;
  };
  const purge = () => get('sessions').deleteMany({ expiresAt: { $lte: new Date() } });
  await purge();
  const timer = setInterval(() => void purge().catch(() => undefined), PURGE_MS).unref();

  return withCollections({
    ...core,
    collection: <T extends object>(name: string) => get(name) as unknown as Collection<T>,
    listCollections: async () => [...new Set([...INDEXED, ...[...collections].filter(([, c]) => c.size() > 0).map(([name]) => name)])],
    close: async () => {
      clearInterval(timer);
      await close();
    },
  });
}
