export interface Env {
  mongoUri: string;
  dbName: string | undefined;
  host: string;
  port: number;
  publicUrl: string;
  trustProxy: boolean;
  allowedPrivateHosts: string[];
}

export function readEnv(e: NodeJS.ProcessEnv = process.env): Env {
  if (!e.MONGODB_URI) throw new Error('MONGODB_URI est absent. Copiez .env.example vers .env et indiquez l’adresse de votre serveur MongoDB.');
  const port = Number(e.PORT ?? 3000);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('PORT invalide');
  return {
    mongoUri: e.MONGODB_URI,
    dbName: e.MONGODB_DB || undefined,
    host: e.HOST ?? '0.0.0.0',
    port,
    publicUrl: (e.PUBLIC_URL ?? '').replace(/\/+$/, ''),
    trustProxy: e.TRUST_PROXY === 'true',
    allowedPrivateHosts: (e.API_ALLOW_PRIVATE_HOSTS ?? '').split(',').map((h) => h.trim().toLowerCase()).filter(Boolean),
  };
}
