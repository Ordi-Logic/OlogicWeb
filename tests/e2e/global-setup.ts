// Les parcours couvrent les fonctions Pro, et la clé privée des licences n'est pas dans le dépôt : ils tournent sur une
// copie du serveur compilé sans clé publique, donc sans verrou. Les verrous sont couverts par tests/api/license.test.ts.
import { readFile, writeFile } from 'node:fs/promises';

export default async function () {
  const built = await readFile('apps/server/dist/server.js', 'utf8');
  const open = built.replace(/-----BEGIN PUBLIC KEY-----[\s\S]*?-----END PUBLIC KEY-----/, '');
  if (open === built) throw new Error('Clé publique de licence introuvable dans le serveur compilé');
  await writeFile('apps/server/dist/server.e2e.js', open);
}
