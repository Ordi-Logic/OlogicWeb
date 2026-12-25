import { resolve } from 'node:path';

// Ce fichier est à la même profondeur dans les sources (src) et dans le serveur compilé (dist).
const appRoot = resolve(import.meta.dirname, '../../..');

export interface Env {
  /** Vide : les données sont enregistrées dans `dataDir`. */
  mongoUri: string;
  dbName: string | undefined;
  dataDir: string;
  host: string;
  port: number;
  publicUrl: string;
  trustProxy: boolean;
  allowedPrivateHosts: string[];
}

export function readEnv(e: NodeJS.ProcessEnv = process.env): Env {
  const port = Number(e.PORT ?? 3000);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('PORT invalide');
  return {
    mongoUri: e.MONGODB_URI?.trim() ?? '',
    dbName: e.MONGODB_DB || undefined,
    dataDir: resolve(appRoot, e.DATA_DIR || 'data'),
    host: e.HOST ?? '0.0.0.0',
    port,
    publicUrl: (e.PUBLIC_URL ?? '').replace(/\/+$/, ''),
    trustProxy: e.TRUST_PROXY === 'true',
    allowedPrivateHosts: (e.API_ALLOW_PRIVATE_HOSTS ?? '').split(',').map((h) => h.trim().toLowerCase()).filter(Boolean),
  };
}
