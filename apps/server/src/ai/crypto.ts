import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Env } from '../env';

/*
 * Les clés d'IA sont chiffrées avec un secret absent de la base : une copie ou une sauvegarde de celle-ci ne suffit pas
 * à les lire. Le secret vient de AI_SECRET_KEY, sinon d'un fichier créé au premier usage dans le dossier des données.
 */
export function createVault(env: Pick<Env, 'aiSecret' | 'dataDir'>) {
  let cached: Promise<Buffer> | undefined;
  const fromFile = async () => {
    const path = join(env.dataDir, 'ai.key');
    await mkdir(env.dataDir, { recursive: true });
    await writeFile(path, randomBytes(32).toString('base64url'), { flag: 'wx', mode: 0o600 }).catch((e: NodeJS.ErrnoException) => {
      if (e.code !== 'EEXIST') throw e;
    });
    return createHash('sha256').update((await readFile(path, 'utf8')).trim()).digest();
  };
  const key = () => (cached ??= env.aiSecret ? Promise.resolve(createHash('sha256').update(env.aiSecret).digest()) : fromFile().catch((e) => { cached = undefined; throw e; }));

  return {
    async seal(text: string): Promise<string> {
      const iv = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', await key(), iv);
      const data = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
      return ['v1', iv, cipher.getAuthTag(), data].map((p) => (typeof p === 'string' ? p : p.toString('base64url'))).join('.');
    },
    /** `null` : chiffrée avec un autre secret, ou abîmée. */
    async open(sealed: string): Promise<string | null> {
      const [version, iv, tag, data] = sealed.split('.');
      if (version !== 'v1' || !iv || !tag || data === undefined) return null;
      try {
        const decipher = createDecipheriv('aes-256-gcm', await key(), Buffer.from(iv, 'base64url'), { authTagLength: 16 });
        decipher.setAuthTag(Buffer.from(tag, 'base64url'));
        return Buffer.concat([decipher.update(Buffer.from(data, 'base64url')), decipher.final()]).toString('utf8');
      } catch {
        return null;
      }
    },
  };
}
export type Vault = ReturnType<typeof createVault>;
