import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MongoMemoryServer } from 'mongodb-memory-server';

/** Base MongoDB temporaire, ou dossier temporaire si la variable STORE vaut « files » ou « sqlite ». */
export async function tempStorage(mode = process.env.STORE ?? 'mongo') {
  if (mode === 'files' || mode === 'sqlite') {
    const dir = await mkdtemp(join(tmpdir(), 'ologic-'));
    const env: Record<string, string> = { DATA_DIR: dir, ...(mode === 'sqlite' ? { SQLITE_PATH: join(dir, 'ologicweb.db') } : {}) };
    return { env, remove: () => rm(dir, { recursive: true, force: true }) };
  }
  const mongo = await MongoMemoryServer.create();
  return { env: { MONGODB_URI: mongo.getUri('cms') } as Record<string, string>, remove: async () => void (await mongo.stop()) };
}
