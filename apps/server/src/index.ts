import { resolve } from 'node:path';
import { buildApp } from './app';
import { createBackups } from './backup';
import type { License } from './license';
import { openStore } from './store';
import { readEnv } from './env';
import { shutdown } from './shutdown';

const root = resolve(import.meta.dirname, '..');

try {
  const env = readEnv();
  const store = await openStore(env);
  const backups = createBackups(store, env, (e) => console.error(`Sauvegarde complète impossible : ${e instanceof Error ? e.message : String(e)}`));
  let license: License | undefined;
  const app = await buildApp(store, {
    onLicense: (l) => (license = l),
    env,
    backups,
    publicDir: resolve(root, 'public'),
    adminDir: resolve(root, '../admin/dist'),
    logger: { level: process.env.LOG_LEVEL ?? 'warn' },
    announceSetup: (token) => console.log(`\n  Première installation : ouvrez ${env.publicUrl || `http://localhost:${env.port}`}/admin/setup\n  Jeton d'installation : ${token}\n`),
  });
  const address = await app.listen({ port: env.port, host: env.host });
  console.log(`OlogicWeb est prêt : ${address} (${store.location})`);
  console.log(`  Hôte : ${env.host}\n  Port : ${env.port}`);
  // Seulement le ou les serveurs : l'identifiant et le mot de passe ne vont pas dans le journal.
  const mongoHosts = /^mongodb(?:\+srv)?:\/\/(?:[^/]*@)?([^/?]+)/.exec(env.mongoUri)?.[1];
  if (mongoHosts) console.log(`  MongoDB : ${mongoHosts}`);
  backups.start();
  license?.start();
  if (env.telemetry) console.log(`Annonce quotidienne à ${env.licenseServerUrl} (« Licence » ou TELEMETRY=false pour la couper)`);
  for (const signal of ['SIGINT', 'SIGTERM'] as const)
    process.once(signal, () => void shutdown({ app, backups, store }, console.error).then((clean) => process.exit(clean ? 0 : 1)));
} catch (e) {
  console.error(`Démarrage impossible : ${e instanceof Error ? e.message : String(e)}`);
  process.exit(1);
}
