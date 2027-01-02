// Utilisé par l'installateur Windows, avec le Node.js livré : écrit le .env d'une première installation,
// puis attend que le service réponde. Aucune dépendance npm.
import { existsSync } from 'node:fs';
import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, isAbsolute, join, resolve } from 'node:path';
import { parseEnv } from 'node:util';

const resolveFrom = (base, path) => (isAbsolute(path) ? path : resolve(base, path));

function quote(value) {
  if (!/[\s#'"]/.test(value)) return value;
  const mark = ["'", '"', '`'].find((q) => !value.includes(q));
  if (!mark || /[\r\n]/.test(value)) throw new Error(`Valeur impossible à écrire dans .env : ${value}`);
  return `${mark}${value}${mark}`;
}

/** Remplace la ligne active, ou l'ajoute. Les autres lignes sont gardées. */
function setValue(lines, key, value) {
  const line = `${key}=${quote(value)}`;
  const pattern = new RegExp(`^\\s*(export\\s+)?${key}\\s*=`);
  const first = lines.findIndex((l) => pattern.test(l));
  const rest = lines.filter((l, i) => i === first || !pattern.test(l));
  if (first < 0) return [...rest, line];
  return rest.map((l) => (pattern.test(l) ? line : l));
}

/**
 * N'écrit rien si `.env` existe déjà (mise à jour ou réinstallation).
 * `importFrom` : dossier d'une installation faite par install.ps1, dont on reprend les réglages et les données.
 */
export async function configure({ dataRoot, port = 3000, storage = 'files', mongoUri = '', telemetry = true, importFrom = '' }) {
  const envFile = join(dataRoot, '.env');
  if (existsSync(envFile)) return false;
  const data = join(dataRoot, 'data');
  const backups = join(dataRoot, 'backups');
  for (const dir of [data, backups, join(dataRoot, 'logs')]) await mkdir(dir, { recursive: true });

  let lines = [];
  let values = {};
  if (importFrom) {
    const source = join(importFrom, '.env');
    const text = existsSync(source) ? await readFile(source, 'utf8') : '';
    lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter((l, i, all) => i < all.length - 1 || l);
    values = parseEnv(lines.join('\n'));
    const oldData = resolveFrom(importFrom, values.DATA_DIR || 'data');
    // Le verrou de l'ancienne installation ne suit pas.
    if (existsSync(oldData)) await cp(oldData, data, { recursive: true, filter: (path) => basename(path) !== '.lock' });
    if (values.SQLITE_PATH) {
      const oldDb = resolveFrom(importFrom, values.SQLITE_PATH);
      const db = join(data, basename(oldDb));
      for (const suffix of ['', '-wal', '-shm']) if (existsSync(oldDb + suffix)) await cp(oldDb + suffix, db + suffix);
      lines = setValue(lines, 'SQLITE_PATH', db);
    }
  } else {
    if (storage === 'mongo' && !/^mongodb(\+srv)?:\/\//.test(mongoUri)) throw new Error("L'adresse doit commencer par mongodb:// ou mongodb+srv://");
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error(`Port invalide : ${port}`);
    lines = setValue(lines, 'PORT', String(port));
    lines = setValue(lines, 'HOST', '0.0.0.0');
    if (storage === 'mongo') lines = setValue(lines, 'MONGODB_URI', mongoUri);
    if (storage === 'sqlite') lines = setValue(lines, 'SQLITE_PATH', join(data, 'ologicweb.db'));
    if (!telemetry) lines = setValue(lines, 'TELEMETRY', 'false');
  }
  lines = setValue(lines, 'DATA_DIR', data);
  if (!values.BACKUP_DIR || !isAbsolute(values.BACKUP_DIR)) lines = setValue(lines, 'BACKUP_DIR', backups);
  await writeFile(envFile, `${lines.join('\r\n')}\r\n`, { flag: 'wx', mode: 0o600 });
  return true;
}

/** Jeton du dernier démarrage : il change à chaque fois tant que l'installation n'est pas faite. */
export const lastToken = (log) => [...log.matchAll(/Jeton d'installation *: *([0-9a-f]+)/g)].at(-1)?.[1] ?? '';

/** Attend la réponse du serveur. Renvoie le jeton d'installation, ou une chaîne vide si le site est déjà installé. */
export async function waitForSite({ dataRoot, tries = 60, delay = 1000 }) {
  const { PORT = '3000' } = parseEnv((await readFile(join(dataRoot, '.env'), 'utf8')).replace(/^\uFEFF/, ''));
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/api/setup`, { signal: AbortSignal.timeout(3000) });
      if (res.ok) {
        if (!(await res.json()).needed) return '';
        const log = join(dataRoot, 'logs', 'OlogicWeb.out.log');
        return existsSync(log) ? lastToken(await readFile(log, 'utf8')) : '';
      }
    } catch {
      // Le serveur démarre encore.
    }
    await new Promise((done) => setTimeout(done, delay));
  }
  throw new Error(`Le serveur ne répond pas sur le port ${PORT}.`);
}

// node configure.mjs write <paramètres.json> | node configure.mjs wait <dossier des données> <fichier du jeton>
if (process.argv[1] && resolve(process.argv[1]) === import.meta.filename) {
  const [command, first, second] = process.argv.slice(2);
  try {
    if (command === 'write') await configure(JSON.parse((await readFile(first, 'utf8')).replace(/^\uFEFF/, '')));
    else if (command === 'wait') await writeFile(second, await waitForSite({ dataRoot: first }));
    else throw new Error('Commande inconnue.');
  } catch (e) {
    console.error(e instanceof Error ? e.message : String(e));
    process.exitCode = 1;
  }
}
