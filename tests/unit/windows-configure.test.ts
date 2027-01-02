import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { configure, lastToken } from '../../deploy/windows/configure.mjs';
import { readEnv } from '../../apps/server/src/env';

let root: string;
let dataRoot: string;
const env = async () => parseEnv(await readFile(join(dataRoot, '.env'), 'utf8'));

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'ologic-win-'));
  dataRoot = join(root, 'Program Data');
});
afterEach(() => rm(root, { recursive: true, force: true }));

describe('configuration de l’installateur Windows', () => {
  it('écrit un .env que le serveur comprend, et ne le remplace jamais', async () => {
    expect(await configure({ dataRoot, port: 8080, storage: 'sqlite', telemetry: false })).toBe(true);
    const read = readEnv(await env());
    expect(read).toMatchObject({ port: 8080, telemetry: false, mongoUri: '', dataDir: join(dataRoot, 'data'), sqlitePath: join(dataRoot, 'data', 'ologicweb.db'), backupDir: join(dataRoot, 'backups') });
    expect(await configure({ dataRoot, port: 9000 })).toBe(false);
    expect((await env()).PORT).toBe('8080');
  });

  it('garde intacte une adresse MongoDB avec des caractères spéciaux', async () => {
    const mongoUri = 'mongodb://u:p#a%27ss@hote:27017/ologicweb?authSource=admin';
    await configure({ dataRoot, storage: 'mongo', mongoUri });
    expect((await env()).MONGODB_URI).toBe(mongoUri);
  });

  it('refuse une adresse MongoDB ou un port invalides', async () => {
    await expect(configure({ dataRoot, storage: 'mongo', mongoUri: 'http://x' })).rejects.toThrow('mongodb://');
    await expect(configure({ dataRoot, port: 0 })).rejects.toThrow('Port invalide');
    expect(existsSync(join(dataRoot, '.env'))).toBe(false);
  });

  it('reprend les réglages et les données d’une installation par script', async () => {
    const old = join(root, 'ancien');
    await mkdir(join(old, 'data', 'users'), { recursive: true });
    await writeFile(join(old, '.env'), "\uFEFFPORT=4000\r\nMAIL_FROM='Mon site <a@exemple.com>'\r\nSQLITE_PATH=data/base.db\r\n");
    await writeFile(join(old, 'data', 'users', 'un.json'), '{}');
    await writeFile(join(old, 'data', 'base.db'), 'base');
    await writeFile(join(old, 'data', '.lock'), '1\n\n');
    await configure({ dataRoot, port: 3000, storage: 'files', importFrom: old });
    expect(await env()).toMatchObject({ PORT: '4000', MAIL_FROM: 'Mon site <a@exemple.com>', SQLITE_PATH: join(dataRoot, 'data', 'base.db'), DATA_DIR: join(dataRoot, 'data') });
    expect(await readFile(join(dataRoot, 'data', 'users', 'un.json'), 'utf8')).toBe('{}');
    expect(await readFile(join(dataRoot, 'data', 'base.db'), 'utf8')).toBe('base');
    expect(existsSync(join(dataRoot, 'data', '.lock'))).toBe(false);
  });

  it('lit le jeton du dernier démarrage', () => {
    expect(lastToken("Jeton d'installation : aa11\nautre\n  Jeton d'installation : bb22\n")).toBe('bb22');
    expect(lastToken('rien')).toBe('');
  });
});
