import { resolve } from 'node:path';
import { buildApp } from './app';
import { connect } from './db';
import { readEnv } from './env';

const root = resolve(import.meta.dirname, '..');

try {
  const env = readEnv();
  const { client, store } = await connect(env.mongoUri, env.dbName);
  const app = await buildApp(store, {
    env,
    publicDir: resolve(root, 'public'),
    adminDir: resolve(root, '../admin/dist'),
    logger: { level: process.env.LOG_LEVEL ?? 'warn' },
    announceSetup: (token) => console.log(`\n  Première installation : ouvrez ${env.publicUrl || `http://localhost:${env.port}`}/admin/setup\n  Jeton d'installation : ${token}\n`),
  });
  const address = await app.listen({ port: env.port, host: env.host });
  console.log(`OlogicWeb est prêt : ${address} (base « ${store.db.databaseName} »)`);
  for (const signal of ['SIGINT', 'SIGTERM'] as const)
    process.once(signal, () => void app.close().then(() => client.close()).then(() => process.exit(0)));
} catch (e) {
  console.error(`Démarrage impossible : ${e instanceof Error ? e.message : String(e)}`);
  process.exit(1);
}
