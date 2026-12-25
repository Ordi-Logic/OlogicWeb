// Commandes « npm run backup » et « npm run restore -- <dossier> --force ».
import { parseArgs } from 'node:util';
import { fullBackup, restoreBackup } from './backup';
import { readEnv } from './env';
import { openStore, type Store } from './store';

const USAGE = 'Utilisation : npm run backup, ou npm run restore -- <dossier de la sauvegarde> [--force]';
let store: Store | undefined;

try {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { force: { type: 'boolean', default: false } } });
  const [command, dir] = positionals;
  if (command !== 'backup' && !(command === 'restore' && dir)) throw new Error(USAGE);
  const env = readEnv();
  store = await openStore(env);
  if (command === 'backup') console.log(`Sauvegarde créée : ${await fullBackup(store, env)}`);
  else {
    console.log(`Restauration vers : ${store.location}`);
    for (const [name, n] of Object.entries(await restoreBackup(dir, store, env, { force: values.force }))) console.log(`  ${name.padEnd(14)} ${n}`);
    console.log('Terminé. Redémarrez le CMS.');
  }
} catch (e) {
  console.error(`Opération impossible : ${e instanceof Error ? e.message : String(e)}`);
  process.exitCode = 1;
} finally {
  await store?.close();
}
