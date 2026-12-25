import { resolve } from 'node:path';
import { build } from 'esbuild';
import './assets.mjs';

const root = resolve(import.meta.dirname, '..');
await build({
  entryPoints: [resolve(root, 'apps/server/src/index.ts')],
  outfile: resolve(root, 'apps/server/dist/server.js'),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node24',
  jsx: 'automatic',
  sourcemap: true,
  // Le code du dépôt est regroupé; les dépendances npm restent dans node_modules.
  plugins: [{ name: 'externes', setup: (b) => b.onResolve({ filter: /^[^./]/ }, (a) => (a.path.startsWith('@ologic/') || a.kind === 'entry-point' ? undefined : { path: a.path, external: true })) }],
});
console.log('Serveur compilé : apps/server/dist/server.js');
