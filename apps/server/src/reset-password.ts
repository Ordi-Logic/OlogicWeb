// Commande « npm run reset-password » : redonne accès à un compte dont le mot de passe ou le téléphone est perdu.
import { existsSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { resetPassword } from './auth/reset';
import { readEnv } from './env';
import { openStore, type Store } from './store';

const USAGE = 'Utilisation : npm run reset-password -- --email adresse@exemple.com [--disable-2fa]';
let store: Store | undefined;

try {
  const { values } = parseArgs({ options: { email: { type: 'string' }, 'disable-2fa': { type: 'boolean', default: false } } });
  if (!values.email) throw new Error(USAGE);
  const env = readEnv();
  if (env.sqlitePath && !existsSync(env.sqlitePath)) throw new Error(`La base SQLite ${env.sqlitePath} n'existe pas.`);
  if (!env.mongoUri && !env.sqlitePath && !existsSync(env.dataDir)) throw new Error(`Le dossier de données ${env.dataDir} n'existe pas.`);
  store = await openStore(env);
  const result = await resetPassword(store, values.email, { disable2fa: values['disable-2fa'] });
  console.log(`Compte : ${result.email}\nNouveau mot de passe : ${result.password}\nChangez-le dans « Mon compte » après la connexion.`);
  if (result.twoFactor) console.log('La double authentification reste active. Sans le téléphone ni un code de secours, relancez avec --disable-2fa.');
} catch (e) {
  console.error(`Réinitialisation impossible : ${e instanceof Error ? e.message : String(e)}`);
  process.exitCode = 1;
} finally {
  await store?.close();
}
