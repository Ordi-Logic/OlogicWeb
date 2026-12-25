// Commande « npm run migrate » : copie le site de MongoDB vers les fichiers, ou l'inverse.
import { existsSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { readEnv } from './env';
import { openFiles, openMongo, type Store } from './store';
import { migrate } from './store/migrate';

const USAGE = 'Utilisation : npm run migrate -- --to files|mongo [--force]';
const opened: Store[] = [];

try {
  const { values } = parseArgs({ options: { to: { type: 'string' }, force: { type: 'boolean', default: false } } });
  if (values.to !== 'files' && values.to !== 'mongo') throw new Error(USAGE);
  const env = readEnv();
  if (!env.mongoUri) throw new Error('Indiquez MONGODB_URI dans .env : la migration a besoin des deux emplacements.');
  if (values.to === 'mongo' && !existsSync(env.dataDir)) throw new Error(`Le dossier de données ${env.dataDir} n'existe pas.`);

  const files = await openFiles(env.dataDir);
  opened.push(files);
  const mongo = await openMongo(env.mongoUri, env.dbName);
  opened.push(mongo);
  const [source, dest] = values.to === 'files' ? [mongo, files] : [files, mongo];

  console.log(`Copie de : ${source.location}\nVers     : ${dest.location}`);
  const counts = await migrate(source, dest, { force: values.force });
  for (const [name, n] of Object.entries(counts)) console.log(`  ${name.padEnd(14)} ${n}`);
  console.log(values.to === 'files' ? 'Terminé. Retirez MONGODB_URI de .env, puis redémarrez le CMS.' : 'Terminé. Gardez MONGODB_URI dans .env, puis redémarrez le CMS.');
} catch (e) {
  console.error(`Migration impossible : ${e instanceof Error ? e.message : String(e)}`);
  process.exitCode = 1;
} finally {
  for (const store of opened) await store.close();
}
