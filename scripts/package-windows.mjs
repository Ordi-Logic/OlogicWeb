// Prépare le contenu de l'installateur Windows dans build/windows/app : Node.js, WinSW, le serveur compilé,
// l'administration et les dépendances de production. Fonctionne sous Windows et sous Linux.
import { Buffer } from 'node:buffer';
import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { cp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

// Versions fixes, vérifiées par leur somme SHA-256.
const NODE = '24.24.0';
const WINSW = '2.15.0';

const root = resolve(import.meta.dirname, '..');
const out = resolve(root, 'build/windows');
const app = resolve(out, 'app');
const cache = resolve(out, 'cache');
const from = (path) => resolve(root, path);
const to = (path) => resolve(app, path);
const run = (command, cwd = root) => execSync(command, { cwd, stdio: 'inherit' });

async function download(url, name, sha256) {
  const file = resolve(cache, name);
  if (!existsSync(file)) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${url} : HTTP ${res.status}`);
    await writeFile(file, Buffer.from(await res.arrayBuffer()));
  }
  const found = createHash('sha256').update(await readFile(file)).digest('hex');
  if (sha256 && found !== sha256) {
    await rm(file);
    throw new Error(`Somme de contrôle incorrecte pour ${name} : ${found}`);
  }
  return file;
}

async function checksum(url, line) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url} : HTTP ${res.status}`);
  const found = (await res.text()).split('\n').find((l) => l.endsWith(`  ${line}`));
  if (!found) throw new Error(`Somme introuvable pour ${line}`);
  return found.split(' ')[0];
}

run('npm run build');
await rm(app, { recursive: true, force: true });
await mkdir(cache, { recursive: true });

// Dépendances de production du seul serveur, pour Windows x64 (sharp a un binaire par système).
const manifests = ['package.json', 'package-lock.json'];
for (const group of ['apps', 'packages'])
  for (const name of await readdir(from(group))) manifests.push(`${group}/${name}/package.json`);
for (const file of manifests) await cp(from(file), to(file));
run('npm ci --omit=dev --workspace=@ologic/server --os=win32 --cpu=x64 --ignore-scripts --no-audit --no-fund', app);
// Les paquets du dépôt sont déjà regroupés dans le serveur compilé.
await rm(to('node_modules/@ologic'), { recursive: true, force: true });
await rm(to('packages'), { recursive: true, force: true });
await rm(to('apps/admin'), { recursive: true, force: true });
await rm(to('package.json'));
await rm(to('package-lock.json'));

const noMaps = { recursive: true, filter: (path) => !path.endsWith('.map') };
await cp(from('apps/server/dist'), to('apps/server/dist'), noMaps);
await cp(from('apps/server/public'), to('apps/server/public'), noMaps);
await cp(from('apps/admin/dist'), to('apps/admin/dist'), noMaps);

const nodeSums = `https://nodejs.org/dist/v${NODE}/SHASUMS256.txt`;
await cp(await download(`https://nodejs.org/dist/v${NODE}/win-x64/node.exe`, `node-${NODE}.exe`, await checksum(nodeSums, 'win-x64/node.exe')), to('node.exe'));
await cp(await download(`https://raw.githubusercontent.com/nodejs/node/v${NODE}/LICENSE`, `node-${NODE}-LICENSE`), to('licences/Node.js.txt'));
await cp(await download(`https://github.com/winsw/winsw/releases/download/v${WINSW}/WinSW.NET462.exe`, `winsw-${WINSW}.exe`, 'ebe20e08107b2bb0b27125d22aee432018b1a55f33fb2f4d9acc678328d0515b'), to('OlogicWeb.exe'));
await cp(await download(`https://raw.githubusercontent.com/winsw/winsw/v${WINSW}/LICENSE.txt`, `winsw-${WINSW}-LICENSE`), to('licences/WinSW.txt'));

await cp(from('deploy/windows/OlogicWeb.xml'), to('OlogicWeb.xml'));
await cp(from('deploy/windows/configure.mjs'), to('outils/configure.mjs'));
const cmd = await readFile(from('deploy/windows/ologicweb.cmd'), 'utf8');
await writeFile(to('outils/ologicweb.cmd'), cmd.replace(/\r?\n/g, '\r\n'));

// Texte affiché par l'installateur : la marque UTF-8 préserve les accents.
await writeFile(to('LICENSE.txt'), `\uFEFF${(await readFile(from('LICENSE.md'), 'utf8')).replace(/^\uFEFF/, '')}`);
const { version } = JSON.parse(await readFile(from('package.json'), 'utf8'));
await writeFile(resolve(out, 'version.iss'), `#define Version "${version}"\r\n`);
console.log(`Contenu prêt : ${app} (version ${version})`);
