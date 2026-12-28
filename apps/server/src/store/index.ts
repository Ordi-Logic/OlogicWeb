import type { Env } from '../env';
import { openFiles } from './files';
import { openMongo } from './mongo';
import { openSqlite } from './sqlite';

export * from './types';
export { openFiles, openMongo, openSqlite };

/** MongoDB ou SQLite selon ce qui est indiqué, sinon les fichiers du dossier de données. */
export const openStore = async (env: Env) => {
  if (env.mongoUri && env.sqlitePath) throw new Error('Indiquez MONGODB_URI ou SQLITE_PATH dans .env, pas les deux.');
  if (env.mongoUri) return openMongo(env.mongoUri, env.dbName);
  return env.sqlitePath ? openSqlite(env.sqlitePath) : openFiles(env.dataDir);
};
