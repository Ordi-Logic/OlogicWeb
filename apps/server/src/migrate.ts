// Commande « npm run migrate » : copie le site d'un stockage à l'autre (fichiers, MongoDB, SQLite).
import { existsSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { readEnv, type Env } from './env';
import { openFiles, openMongo, openSqlite, type Store } from './store';
import { migrate } from './store/migrate';

const USAGE = 'Utilisation : npm run migrate -- --to files|mongo|sqlite [--from files|mongo|sqlite] [--force]';
const KINDS = ['files', 'mongo', 'sqlite'] as const;
type Kind = (typeof KINDS)[number];
const isKind = (v: string | undefined): v is Kind => (KINDS as readonly (string | undefined)[]).includes(v);
const opened: Store[] = [];

/** Sans « --from » : l'autre base configurée, sinon les fichiers. */
function sourceFor(to: Kind, env: Env): Kind {
  const bases = ([env.mongoUri && 'mongo', env.sqlitePath && 'sqlite'].filter(Boolean) as Kind[]).filter((k) => k !== to);
  if (bases.length > 1) throw new Error('MONGODB_URI et SQLITE_PATH sont tous deux indiqués : précisez la source avec --from.');
  if (bases.length) return bases[0];
  if (to === 'files') throw new Error('Indiquez MONGODB_URI ou SQLITE_PATH dans .env : la migration a besoin des deux emplacements.');
  return 'files';
}

/** La source doit exister ; la destination est créée au besoin. */
function open(kind: Kind, env: Env, source: boolean) {
  if (kind === 'mongo') {
    if (!env.mongoUri) throw new Error('Indiquez MONGODB_URI dans .env.');
    return openMongo(env.mongoUri, env.dbName);
  }
  if (kind === 'sqlite') {
    if (!env.sqlitePath) throw new Error('Indiquez SQLITE_PATH dans .env.');
    if (source && !existsSync(env.sqlitePath)) throw new Error(`La base SQLite ${env.sqlitePath} n'existe pas.`);
    return openSqlite(env.sqlitePath);
  }
  if (source && !existsSync(env.dataDir)) throw new Error(`Le dossier de données ${env.dataDir} n'existe pas.`);
  return openFiles(env.dataDir);
}

try {
  const { values } = parseArgs({ options: { from: { type: 'string' }, to: { type: 'string' }, force: { type: 'boolean', default: false } } });
  const { to, from: asked } = values;
  if (!isKind(to) || (asked !== undefined && !isKind(asked))) throw new Error(USAGE);
  const env = readEnv();
  const from = isKind(asked) ? asked : sourceFor(to, env);
  if (from === to) throw new Error(USAGE);

  const source = await open(from, env, true);
  opened.push(source);
  const dest = await open(to, env, false);
  opened.push(dest);

  console.log(`Copie de : ${source.location}\nVers     : ${dest.location}`);
  const counts = await migrate(source, dest, { force: values.force });
  for (const [name, n] of Object.entries(counts)) console.log(`  ${name.padEnd(14)} ${n}`);
  const keep = { files: 'Retirez MONGODB_URI et SQLITE_PATH de .env', mongo: 'Gardez seulement MONGODB_URI dans .env (sans SQLITE_PATH)', sqlite: 'Gardez seulement SQLITE_PATH dans .env (sans MONGODB_URI)' };
  console.log(`Terminé. ${keep[to]}, puis redémarrez le CMS.`);
} catch (e) {
  console.error(`Migration impossible : ${e instanceof Error ? e.message : String(e)}`);
  process.exitCode = 1;
} finally {
  for (const store of opened) await store.close();
}
