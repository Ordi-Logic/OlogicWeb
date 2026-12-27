// Sauvegarde complète : une copie du stockage sous forme de dossier de données, utilisable telle quelle en mode fichiers.
import { existsSync } from 'node:fs';
import { readdir, rename, rm, stat } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import type { FastifyInstance } from 'fastify';
import type { FullBackupStatus } from '@ologic/shared';
import type { Env } from './env';
import { openFiles, type Store } from './store';
import { migrate } from './store/migrate';

/** Seuls les dossiers nommés ainsi sont gérés : la rotation ne supprime jamais autre chose. */
const NAME_RE = /^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z$/;
const nameOf = (date: Date) => date.toISOString().replace(/[:.]/g, '-');
const dateOf = (name: string) => new Date(name.replace(/T(\d{2})-(\d{2})-(\d{2})-(\d{3})Z$/, 'T$1:$2:$3.$4Z'));
const inside = (child: string, parent: string) => child === parent || child.startsWith(parent + sep);
const STALE_MS = 24 * 3600_000;
const CHECK_MS = 10 * 60_000;

async function namesIn(dir: string): Promise<string[]> {
  if (!existsSync(dir)) return [];
  return (await readdir(dir)).filter((n) => NAME_RE.test(n)).sort();
}

export async function fullBackup(store: Store, { backupDir, backupKeep, dataDir }: Env, now = new Date()): Promise<string> {
  if (!backupDir) throw new Error('Indiquez BACKUP_DIR dans .env.');
  if (inside(backupDir, dataDir)) throw new Error('BACKUP_DIR doit être hors du dossier de données.');
  // Restes d'une sauvegarde interrompue par un arrêt du serveur.
  for (const entry of existsSync(backupDir) ? await readdir(backupDir) : []) {
    const path = join(backupDir, entry);
    if (entry.endsWith('.partial') && NAME_RE.test(entry.slice(0, -8)) && now.getTime() - (await stat(path)).mtimeMs > STALE_MS) await rm(path, { recursive: true, force: true });
  }
  const path = join(backupDir, nameOf(now));
  const partial = `${path}.partial`;
  try {
    const dest = await openFiles(partial);
    try {
      await migrate(store, dest);
    } finally {
      await dest.close();
    }
    await rename(partial, path);
  } catch (e) {
    await rm(partial, { recursive: true, force: true });
    throw e;
  }
  for (const old of (await namesIn(backupDir)).slice(0, -backupKeep)) await rm(join(backupDir, old), { recursive: true, force: true });
  return path;
}

/** Remplace le contenu du stockage par celui d'une sauvegarde. Le CMS doit être arrêté. */
export async function restoreBackup(dir: string, dest: Store, { dataDir }: Env, { force = false } = {}) {
  const path = resolve(dir);
  if (path.endsWith('.partial') || !existsSync(join(path, 'users'))) throw new Error(`${path} n'est pas une sauvegarde complète.`);
  if (dest.kind === 'files' && inside(path, dataDir)) throw new Error('La sauvegarde ne peut pas se trouver dans le dossier de données.');
  const source = await openFiles(path);
  try {
    return await migrate(source, dest, { force });
  } finally {
    await source.close();
  }
}

export function createBackups(store: Store, env: Env, onError: (e: unknown) => void = () => undefined) {
  let running: Promise<void> | null = null;
  let error: string | null = null;
  let failedAt = 0;
  let listener: ((status: FullBackupStatus) => Promise<void>) | null = null;
  let timer: NodeJS.Timeout | undefined;

  const run = () =>
    (running ??= (async () => {
      try {
        // Avant l'installation, il n'y a rien à copier.
        if (!(await store.users.countDocuments({}, { limit: 1 }))) return;
        await fullBackup(store, env);
        error = null;
      } catch (e) {
        error = e instanceof Error ? e.message : String(e);
        failedAt = Date.now();
        onError(e);
      }
    })().finally(() => (running = null)));

  const last = async () => (await namesIn(env.backupDir)).at(-1);
  const runIfDue = async () => {
    const name = await last();
    if (!name || Date.now() - dateOf(name).getTime() >= env.backupEveryHours * 3600_000) await run();
  };

  async function status(): Promise<FullBackupStatus> {
    let names: string[] = [];
    let unreadable: string | null = null;
    try {
      if (env.backupDir) names = await namesIn(env.backupDir);
    } catch (e) {
      unreadable = e instanceof Error ? e.message : String(e);
    }
    const name = names.at(-1);
    const last = name ? dateOf(name).getTime() : 0;
    // Une copie faite depuis l'échec, par la commande par exemple, met fin à la panne.
    const current = unreadable ?? (error && last < failedAt ? error : null);
    // Deux intervalles sans copie, et au moins une heure de marge.
    const late = last > 0 && env.backupEveryHours > 0 && Date.now() - last > (env.backupEveryHours * 2 + 1) * 3600_000;
    const problem = !env.backupDir ? null : current ? 'failed' : late ? 'stale' : null;
    return { enabled: Boolean(env.backupDir), everyHours: env.backupEveryHours, count: names.length, lastAt: name ? dateOf(name).toISOString() : null, error: current, problem };
  }

  /** Copie au besoin, puis fait part de l'état à qui l'attend. */
  const check = async () => {
    await runIfDue().catch(onError);
    await status().then((s) => listener?.(s)).catch(onError);
  };

  return {
    run,
    runIfDue,
    check,
    status,
    onCheck(next: (status: FullBackupStatus) => Promise<void>) {
      listener = next;
    },
    /** Copie tout de suite si la dernière est trop ancienne, puis vérifie régulièrement. */
    start() {
      if (!env.backupDir || !env.backupEveryHours) return;
      void check();
      timer = setInterval(() => void check(), CHECK_MS).unref();
    },
    async stop() {
      clearInterval(timer);
      await running;
    },
  };
}
export type Backups = ReturnType<typeof createBackups>;

export function registerBackups(app: FastifyInstance, backups: Backups) {
  app.get('/api/full-backup', { config: { access: 'admin' } }, () => backups.status());
}
