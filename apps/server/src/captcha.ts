// Captcha des formulaires : le navigateur doit trouver un nombre tel que l'empreinte du défi commence par des zéros.
import { createHash } from 'node:crypto';
import { newId } from '@ologic/shared';
import type { Store } from './store';

export const CAPTCHA_BITS = 16;
const LIFETIME = 10 * 60_000;

export async function newChallenge(store: Store, formId: string) {
  await store.captchas.deleteMany({ expiresAt: { $lt: Date.now() } });
  const id = newId();
  await store.captchas.insertOne({ _id: id, formId, expiresAt: Date.now() + LIFETIME });
  return { id, bits: CAPTCHA_BITS };
}

export const solves = (id: string, n: string) => createHash('sha256').update(`${id}:${n}`).digest().readUInt32BE(0) >>> (32 - CAPTCHA_BITS) === 0;

/** `answer` vaut « défi:nombre ». Le défi est retiré dès qu'il est utilisé : il ne sert qu'une fois. */
export async function checkCaptcha(store: Store, formId: string, answer: unknown): Promise<boolean> {
  const match = typeof answer === 'string' ? /^([\w-]{1,64}):(\d{1,12})$/.exec(answer) : null;
  if (!match || !solves(match[1], match[2])) return false;
  const { deletedCount } = await store.captchas.deleteOne({ _id: match[1], formId, expiresAt: { $gte: Date.now() } });
  return deletedCount === 1;
}
