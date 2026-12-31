import { mkdir, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createBackups, fullBackup, restoreBackup } from '../../apps/server/src/backup';
import { readEnv, type Env } from '../../apps/server/src/env';
import { openStore, type Store } from '../../apps/server/src/store';
import { tempStorage } from '../storage';

describe.each(['mongo', 'files', 'sqlite'])('sauvegarde complète (%s)', (mode) => {
  let storage: Awaited<ReturnType<typeof tempStorage>>;
  let store: Store;
  let env: Env;
  let dir = '';
  const user = { _id: 'u', email: 'a@test.ca', name: 'Ada', roles: ['admin' as const], passwordHash: 'h', createdAt: '', lastLoginAt: null };
  const image = () =>
    new Promise<void>((resolve, reject) => {
      const up = store.media.openUploadStreamWithId('img', 'a.png', { metadata: { contentType: 'image/png' } });
      up.on('finish', () => resolve()).on('error', reject);
      up.end(Buffer.from('contenu'));
    });

  beforeAll(async () => {
    storage = await tempStorage(mode);
    dir = await mkdtemp(join(tmpdir(), 'ologic-copies-'));
    env = readEnv({ ...storage.env, BACKUP_DIR: dir, BACKUP_KEEP: '2' });
    store = await openStore(env);
  });
  afterAll(async () => {
    await store.close();
    await storage.remove();
    await rm(dir, { recursive: true, force: true });
  });

  it('attend l’installation', async () => {
    await createBackups(store, env).run();
    expect(await readdir(dir)).toEqual([]);
  });

  it('restaure les documents et les images', async () => {
    await store.users.insertOne(user);
    await image();
    const path = await fullBackup(store, env);
    await store.users.updateOne({ _id: 'u' }, { $set: { name: 'Autre' } });
    await store.media.delete('img');
    await expect(restoreBackup(path, store, env)).rejects.toThrow('contient déjà des données');
    await restoreBackup(path, store, env, { force: true });
    expect((await store.users.findOne({ _id: 'u' }))!.name).toBe('Ada');
    expect(await store.media.find({ _id: 'img' }).hasNext()).toBe(true);
  });

  it('ne garde que les plus récentes, sans toucher au reste', async () => {
    await mkdir(join(dir, 'mes-documents'));
    for (const day of [1, 2, 3]) await fullBackup(store, env, new Date(Date.UTC(2030, 0, day)));
    expect((await readdir(dir)).sort()).toEqual(['2030-01-02T00-00-00-000Z', '2030-01-03T00-00-00-000Z', 'mes-documents']);
  });

  it('ne copie que si la dernière est trop ancienne', async () => {
    const backups = createBackups(store, env);
    await backups.runIfDue();
    expect(await backups.status()).toMatchObject({ enabled: true, count: 2, lastAt: '2030-01-03T00:00:00.000Z', error: null });
  });

  it('refuse un dossier inadéquat', async () => {
    await expect(fullBackup(store, { ...env, backupDir: join(env.dataDir, 'copies') })).rejects.toThrow('hors du dossier');
    await expect(restoreBackup(join(dir, 'mes-documents'), store, env)).rejects.toThrow('pas une sauvegarde');
  });
});
