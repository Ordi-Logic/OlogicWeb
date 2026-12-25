import { describe, expect, it } from 'vitest';
import { base32Decode, base32Encode, currentStep, hashRecovery, hotp, verifyTotp } from '../../apps/server/src/auth/totp';

const KEY = Buffer.from('12345678901234567890');

describe('codes à usage unique', () => {
  // Valeurs de l'annexe B de la RFC 6238 (SHA-1, 8 chiffres).
  it.each([[59, '94287082'], [1111111109, '07081804'], [1234567890, '89005924'], [20000000000, '65353130']])('à %i s', (time, code) => {
    expect(hotp(KEY, currentStep(time * 1000), 8)).toBe(code);
  });
  it('encode et décode en base 32', () => {
    expect(base32Encode(KEY)).toBe('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
    expect(base32Decode(base32Encode(KEY))).toEqual(KEY);
  });
  it('tolère un intervalle d’écart et refuse un code déjà utilisé', () => {
    const secret = base32Encode(KEY), now = 1234567890_000, step = currentStep(now);
    const code = hotp(KEY, step - 1);
    expect(verifyTotp(secret, code, -1, now)).toBe(step - 1);
    expect(verifyTotp(secret, code, step - 1, now)).toBeNull();
    expect(verifyTotp(secret, hotp(KEY, step - 3), -1, now)).toBeNull();
    expect(verifyTotp(secret, 'abcdef', -1, now)).toBeNull();
  });
  it('ignore la casse et le tiret des codes de secours', () => {
    expect(hashRecovery('abcde-fghij')).toBe(hashRecovery('ABCDEFGHIJ'));
  });
});
