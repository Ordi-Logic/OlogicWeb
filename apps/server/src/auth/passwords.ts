import { argon2, randomBytes, timingSafeEqual } from 'node:crypto';

const PARAMS = { memory: 19456, passes: 2, parallelism: 1, tagLength: 32 };

const derive = (password: string, nonce: Buffer, p: typeof PARAMS) =>
  new Promise<Buffer>((resolve, reject) => argon2('argon2id', { message: password, nonce, ...p }, (err, key) => (err ? reject(err) : resolve(key))));

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await derive(password, salt, PARAMS);
  return `argon2id$${PARAMS.memory}$${PARAMS.passes}$${PARAMS.parallelism}$${salt.toString('base64')}$${key.toString('base64')}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [algo, memory, passes, parallelism, salt, key] = stored.split('$');
  if (algo !== 'argon2id' || !key) return false;
  const expected = Buffer.from(key, 'base64');
  const actual = await derive(password, Buffer.from(salt, 'base64'), { memory: +memory, passes: +passes, parallelism: +parallelism, tagLength: expected.length });
  return timingSafeEqual(expected, actual);
}
