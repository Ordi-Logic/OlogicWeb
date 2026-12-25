import type { Env } from '../env';
import { openFiles } from './files';
import { openMongo } from './mongo';

export * from './types';
export { openFiles, openMongo };

/** MongoDB si son adresse est indiquée, sinon les fichiers du dossier de données. */
export const openStore = (env: Env) => (env.mongoUri ? openMongo(env.mongoUri, env.dbName) : openFiles(env.dataDir));
