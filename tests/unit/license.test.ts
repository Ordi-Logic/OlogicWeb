import { generateKeyPairSync, sign } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { evaluate, readKey } from '../../apps/server/src/license';
import { licenseKey, testKeys } from '../license';

const { publicKey } = testKeys;
const release = '2027-01-15';
const read = (payload: object) => readKey(licenseKey(payload), publicKey);
const at = (iso: string) => Date.parse(iso);

describe('clé de licence', () => {
  it('accepte une clé signée et refuse les autres', () => {
    expect(readKey(`  ${licenseKey()}  `, publicKey)?.licensedTo).toBe('Club test');
    const other = generateKeyPairSync('ed25519').privateKey;
    const body = licenseKey().split('.').slice(0, 2).join('.');
    expect(readKey(`${body}.${sign(null, Buffer.from(body), other).toString('base64url')}`, publicKey)).toBeNull();
    expect(readKey(licenseKey({}, 'OLOGIC-V1'), publicKey)).toBeNull();
    const [prefix, payload, signature] = licenseKey().split('.');
    expect(readKey(`${prefix}.${payload}x.${signature}`, publicKey)).toBeNull();
    expect(readKey(licenseKey(), '')).toBeNull();
  });

  it('reste Pro sans échéance, pour les versions publiées pendant les mises à jour incluses', () => {
    const payload = read({ supportUntil: '2027-06-01T00:00:00Z' });
    expect(evaluate(payload, release, at('2040-01-01'))).toMatchObject({ edition: 'pro', reason: null });
    expect(evaluate(payload, '2027-07-01')).toEqual({ edition: 'community', reason: 'version', features: [] });
  });

  it('laisse 14 jours de grâce après l’échéance', () => {
    const payload = read({ expiresAt: '2027-03-01T00:00:00Z' });
    expect(evaluate(payload, release, at('2027-02-28')).edition).toBe('pro');
    expect(evaluate(payload, release, at('2027-03-10')).edition).toBe('grace');
    expect(evaluate(payload, release, at('2027-03-16'))).toMatchObject({ edition: 'community', reason: 'expired' });
  });

  it('ne donne que les fonctions inscrites dans la clé', () => {
    expect(evaluate(read({ features: ['mailings', 'inconnue'] }), release).features).toEqual(['mailings']);
    expect(evaluate(null, release)).toEqual({ edition: 'community', reason: null, features: [] });
  });
});
