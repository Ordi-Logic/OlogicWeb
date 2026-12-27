import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createBackupAlert } from '../../apps/server/src/backup-alert';
import { createBackups } from '../../apps/server/src/backup';
import { readEnv } from '../../apps/server/src/env';
import { createMailService, type Mail } from '../../apps/server/src/mail';
import { startApp, type TestApp } from './helpers';

let t: TestApp;
let dir = '';
beforeAll(async () => {
  t = await startApp();
  dir = await mkdtemp(join(tmpdir(), 'ologic-alerte-'));
});
afterAll(async () => {
  await t.stop();
  await rm(dir, { recursive: true, force: true });
});

describe('alerte de sauvegarde', () => {
  it('écrit une fois aux administrateurs par panne, et de nouveau après un retour à la normale', async () => {
    await t.addUser('lecture');
    const inbox: Mail[] = [];
    const mailer = await createMailService(t.store, async (m) => void inbox.push(m));
    const target = join(dir, 'copies');
    const backups = createBackups(t.store, readEnv({ BACKUP_DIR: target, MONGODB_URI: '', DATA_DIR: join(dir, 'donnees') }));
    backups.onCheck(createBackupAlert(t.store, readEnv({ PUBLIC_URL: 'https://site.test' }), mailer, { warn: () => undefined }));

    // Un fichier à la place du dossier : la copie ne peut pas se faire.
    await writeFile(target, '');
    await backups.check();
    await backups.check();
    expect(await backups.status()).toMatchObject({ problem: 'failed' });
    expect(inbox.map((m) => m.to)).toEqual(['admin@test.ca']);
    expect(inbox[0].text).toContain('https://site.test/admin/transfert');

    await rm(target);
    await backups.run();
    await backups.check();
    expect(await backups.status()).toMatchObject({ problem: null, error: null, count: 1 });

    await rm(target, { recursive: true });
    await writeFile(target, '');
    await backups.check();
    expect(inbox).toHaveLength(2);
  });
});
