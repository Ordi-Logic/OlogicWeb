import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { Readable, Writable } from 'node:stream';
import type { DatabaseSync } from 'node:sqlite';
import { BSON } from 'mongodb';
import { copy, cursor, duplicate, isBucket, memoryStore, NAME_RE, queue } from './memory';
import { CACHE_BUCKET, type Bucket, type Doc, type Store, type StoredFile } from './types';

/*
 * Mode SQLite : tout le site dans un seul fichier. Les documents (voir `memory.ts`) sont enregistrés en JSON étendu,
 * les images et les sauvegardes internes en BLOB.
 */

const { EJSON } = BSON;
const SCHEMA_VERSION = 1;
const SQLITE_BUSY = 5;

const stringify = (v: unknown) => EJSON.stringify(v, undefined, 0, { relaxed: true });
const parse = (text: string) => EJSON.parse(text, { relaxed: true }) as Doc;

function bucket(db: DatabaseSync, name: string): Bucket {
  const serial = queue();
  const all = db.prepare('SELECT id, filename, length, uploadDate, metadata FROM files WHERE bucket = ? ORDER BY rowid');
  const exists = db.prepare('SELECT 1 FROM files WHERE bucket = ? AND id = ?');
  const insert = db.prepare('INSERT INTO files (bucket, id, filename, length, uploadDate, metadata, content) VALUES (?, ?, ?, ?, ?, ?, ?)');
  const read = db.prepare('SELECT content FROM files WHERE bucket = ? AND id = ?');
  const remove = db.prepare('DELETE FROM files WHERE bucket = ? AND id = ?');
  const update = db.prepare('UPDATE files SET content = ?, length = ?, metadata = COALESCE(?, metadata) WHERE bucket = ? AND id = ?');
  const relabel = db.prepare('UPDATE files SET filename = COALESCE(?, filename), metadata = COALESCE(?, metadata) WHERE bucket = ? AND id = ?');
  const redate = db.prepare('UPDATE files SET uploadDate = ? WHERE bucket = ? AND id = ?');
  const missing = (id: string) => new Error(`Fichier introuvable : ${id}`);
  const metadataText = (metadata?: Doc) => (metadata === undefined ? null : stringify(copy(metadata)));

  const list = (): Doc[] =>
    all.all(name).map((r) => copy({ _id: r.id, filename: r.filename, length: r.length, uploadDate: new Date(Number(r.uploadDate)), metadata: r.metadata === null ? undefined : parse(String(r.metadata)) }));

  return {
    find: (filter = {}) => cursor<StoredFile>(list, filter),
    openUploadStreamWithId(id, filename, options) {
      const chunks: Buffer[] = [];
      return new Writable({
        write(chunk: Buffer, _encoding, done) {
          chunks.push(chunk);
          done();
        },
        final(done) {
          serial(async () => {
            if (exists.get(name, id)) throw duplicate('_id');
            const content = Buffer.concat(chunks);
            insert.run(name, id, filename, content.length, Date.now(), metadataText(options?.metadata), content);
          }).then(() => done(), done);
        },
      });
    },
    openDownloadStream(id) {
      return new Readable({
        read() {
          try {
            // Comme avec GridFS, un identifiant inconnu donne une erreur à la lecture du flux.
            const row = read.get(name, id);
            if (!row) throw missing(id);
            const content = row.content as Uint8Array;
            if (content.length) this.push(Buffer.from(content.buffer, content.byteOffset, content.length));
            this.push(null);
          } catch (e) {
            this.destroy(e as Error);
          }
        },
      });
    },
    delete: (id) =>
      serial(async () => {
        if (!remove.run(name, id).changes) throw missing(id);
      }),
    replace: (id, content, metadata) =>
      serial(async () => {
        if (!update.run(content, content.length, metadataText(metadata), name, id).changes) throw missing(id);
      }),
    update: (id, { filename, metadata }) =>
      serial(async () => {
        if (!relabel.run(filename ?? null, metadataText(metadata), name, id).changes) throw missing(id);
      }),
    setUploadDate: (id, date) =>
      serial(async () => {
        if (!redate.run(date.getTime(), name, id).changes) throw missing(id);
      }),
  };
}

/** Ouvre la base et la réserve à ce processus jusqu'à sa fermeture : les documents en mémoire doivent rester à jour. */
async function connect(file: string): Promise<DatabaseSync> {
  // Importé ici seulement : les autres modes n'ont pas à charger SQLite.
  const { DatabaseSync } = await import('node:sqlite');
  await mkdir(dirname(file), { recursive: true, mode: 0o700 });
  // La base contient les mots de passe hachés et les jetons : elle est créée pour son seul propriétaire. Un fichier
  // existant n'est pas rouvert, car le refermer lèverait les verrous d'une connexion de ce processus.
  await writeFile(file, '', { flag: 'wx', mode: 0o600 }).catch((e: NodeJS.ErrnoException) => {
    if (e.code !== 'EEXIST') throw e;
  });
  let db: DatabaseSync | undefined;
  try {
    db = new DatabaseSync(file);
    db.exec('PRAGMA locking_mode = EXCLUSIVE; PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL');
    const version = Number(db.prepare('PRAGMA user_version').get()!.user_version);
    if (version > SCHEMA_VERSION) throw new Error('elle vient d’une version plus récente d’OlogicWeb');
    db.exec(`
      BEGIN IMMEDIATE;
      CREATE TABLE IF NOT EXISTS documents (collection TEXT NOT NULL, id TEXT NOT NULL, doc TEXT NOT NULL, UNIQUE (collection, id));
      CREATE TABLE IF NOT EXISTS files (bucket TEXT NOT NULL, id TEXT NOT NULL, filename TEXT NOT NULL, length INTEGER NOT NULL, uploadDate INTEGER NOT NULL, metadata TEXT, content BLOB NOT NULL, UNIQUE (bucket, id));
      PRAGMA user_version = ${SCHEMA_VERSION};
      COMMIT;
    `);
    return db;
  } catch (e) {
    db?.close();
    const busy = (Number((e as { errcode?: number }).errcode) & 0xff) === SQLITE_BUSY;
    const reason = busy ? 'elle est déjà utilisée par un autre processus. Arrêtez-le' : e instanceof Error ? e.message : String(e);
    throw new Error(`Impossible d'ouvrir la base SQLite ${file} : ${reason}.`, { cause: e });
  }
}

export async function openSqlite(path: string): Promise<Store> {
  const file = resolve(path);
  const db = await connect(file);
  try {
    const loaded = new Map<string, Doc[]>();
    for (const row of db.prepare('SELECT collection, doc FROM documents ORDER BY rowid').all()) {
      const name = String(row.collection);
      if (!NAME_RE.test(name) || isBucket(name)) continue;
      let docs = loaded.get(name);
      if (!docs) loaded.set(name, (docs = []));
      docs.push(parse(String(row.doc)));
    }
    // La mise à jour sur conflit garde la place du document, donc l'ordre d'insertion.
    const put = db.prepare('INSERT INTO documents (collection, id, doc) VALUES (?, ?, ?) ON CONFLICT (collection, id) DO UPDATE SET doc = excluded.doc');
    const remove = db.prepare('DELETE FROM documents WHERE collection = ? AND id = ?');

    return await memoryStore({
      kind: 'sqlite',
      location: `base SQLite ${file}`,
      loaded,
      persist: (name) => ({
        put: async (doc, key) => void put.run(name, key, stringify(doc)),
        remove: async (key) => void remove.run(name, key),
      }),
      close: async () => db.close(),
      media: bucket(db, 'media'),
      backups: bucket(db, 'backups'),
      variants: bucket(db, CACHE_BUCKET),
      shopFiles: bucket(db, 'shopFiles'),
    });
  } catch (e) {
    db.close();
    throw e;
  }
}
