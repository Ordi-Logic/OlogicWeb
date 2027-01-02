import { createHash, randomBytes } from 'node:crypto';
import { createReadStream, readFileSync } from 'node:fs';
import { mkdir, open, readdir, readFile, rename, rm, writeFile, type FileHandle } from 'node:fs/promises';
import { uptime } from 'node:os';
import { join, resolve } from 'node:path';
import { Writable } from 'node:stream';
import { BSON } from 'mongodb';
import { copy, cursor, duplicate, idKey, isBucket, memoryStore, NAME_RE, queue, type Persist } from './memory';
import { CACHE_BUCKET, type Bucket, type Doc, type Store, type StoredFile } from './types';

/*
 * Mode fichiers : un dossier par collection, un fichier JSON par document (voir `memory.ts`).
 */

const { EJSON } = BSON;

/** Nom de fichier sûr : l'identifiant lui-même s'il est simple, sinon son empreinte. */
const fileName = (id: unknown): string => (typeof id === 'string' && /^[a-z0-9_][a-z0-9_-]{0,99}$/.test(id) ? id : `~${createHash('sha256').update(idKey(id)).digest('hex').slice(0, 40)}`);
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

/** Fichiers d'une collection. Un document déjà lu garde le nom de son fichier. */
function persister(dir: string, files: Map<string, string>): Persist {
  let made = false;
  return {
    async put(doc, key) {
      if (!made) {
        await makeDir(dir);
        made = true;
      }
      const file = files.get(key) ?? fileName(doc._id);
      await writeAtomic(join(dir, `${file}.json`), EJSON.stringify(doc, undefined, 2, { relaxed: true }));
      files.set(key, file);
    },
    async remove(key) {
      await rm(join(dir, `${files.get(key)!}.json`), { force: true });
      files.delete(key);
    },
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
    update: (id, { filename, metadata }) =>
      serial(async () => {
        const { file, doc } = get(id);
        await saveMeta(file, copy({ ...doc, filename: filename ?? doc.filename, metadata: metadata ?? doc.metadata }));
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

const linuxBootId = () => readFileSync('/proc/sys/kernel/random/boot_id', 'utf8').trim();

/** Change à chaque démarrage de la machine : un numéro de processus d'avant ce démarrage ne compte plus. */
export function bootId(read: () => string = linuxBootId): string {
  try {
    return read();
  } catch {
    // Sans identifiant du système (Windows, macOS) : l'heure du démarrage, en secondes.
    return `t:${Math.round(Date.now() / 1000 - uptime())}`;
  }
}

/** L'heure calculée varie un peu, et suit les corrections de l'horloge : d'où la tolérance. */
export function sameBoot(recorded: string, current: string): boolean {
  // Un verrou écrit sans identifiant, par une version antérieure, peut appartenir à ce démarrage.
  if (!recorded || recorded === current) return true;
  return recorded.startsWith('t:') && current.startsWith('t:') && Math.abs(Number(recorded.slice(2)) - Number(current.slice(2))) <= 60;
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
        if (attempt || (sameBoot(boot, bootId()) && Number(pid) !== process.pid && Number(pid) > 0 && alive(Number(pid)))) throw busy(pid);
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
    const loaded = new Map<string, Doc[]>();
    const files = new Map<string, Map<string, string>>();
    const existing = (await readdir(root, { withFileTypes: true })).filter((d) => d.isDirectory() && NAME_RE.test(d.name) && !isBucket(d.name));
    for (const { name } of existing) {
      const entries = await readDocs(join(root, name));
      loaded.set(name, entries.map((e) => e.doc));
      files.set(name, new Map(entries.map((e) => [idKey(e.doc._id), e.file])));
    }

    return await memoryStore({
      kind: 'files',
      location: `fichiers dans ${root}`,
      loaded,
      persist: (name) => persister(join(root, name), files.get(name) ?? new Map()),
      close: release,
      media: await bucket(root, 'media'),
      backups: await bucket(root, 'backups'),
      variants: await bucket(root, CACHE_BUCKET),
      shopFiles: await bucket(root, 'shopFiles'),
    });
  } catch (e) {
    await release();
    throw e;
  }
}
