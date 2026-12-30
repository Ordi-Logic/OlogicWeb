// Paire de clés propre aux tests, et clés de licence au format d'OlogicLicensing.
import { generateKeyPairSync, randomUUID, sign } from 'node:crypto';
import { PRO_FEATURES } from '@ologic/shared';

const pair = generateKeyPairSync('ed25519');
export const testKeys = { publicKey: pair.publicKey.export({ type: 'spki', format: 'pem' }).toString() };

export function licenseKey(overrides: object = {}, prefix = 'OLOGICWEB-V1') {
  const payload = { licenseId: randomUUID(), licensedTo: 'Club test', tier: 'pro', maxInstances: 2, features: PRO_FEATURES, issuedAt: '2026-12-01T00:00:00.000Z', expiresAt: null, supportUntil: '2099-01-01T00:00:00.000Z', ...overrides };
  const body = `${prefix}.${Buffer.from(JSON.stringify(payload)).toString('base64url')}`;
  return `${body}.${sign(null, Buffer.from(body), pair.privateKey).toString('base64url')}`;
}
