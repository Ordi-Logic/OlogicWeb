// Copie les polices fournies par les paquets @fontsource vers les fichiers publics du serveur.
import { copyFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const from = resolve(root, 'node_modules/@fontsource-variable');
const to = resolve(root, 'apps/server/public/fonts');
mkdirSync(to, { recursive: true });
for (const font of readdirSync(from))
  for (const subset of ['latin', 'latin-ext']) {
    const file = resolve(from, font, 'files', `${font}-${subset}-wght-normal.woff2`);
    if (existsSync(file)) copyFileSync(file, resolve(to, `${font}-${subset}.woff2`));
  }
