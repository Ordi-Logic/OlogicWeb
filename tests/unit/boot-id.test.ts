import { uptime } from 'node:os';
import { describe, expect, it } from 'vitest';
import { bootId, sameBoot } from '../../apps/server/src/store/files';

const unreadable = () => {
  throw new Error('pas de /proc');
};

describe('identifiant de démarrage du verrou', () => {
  it('se déduit de l’heure du démarrage quand le système n’en fournit pas', () => {
    const id = bootId(unreadable);
    expect(id).toMatch(/^t:\d+$/);
    expect(Math.abs(Number(id.slice(2)) - (Date.now() / 1000 - uptime()))).toBeLessThan(5);
  });

  it('tolère un petit écart d’horloge, mais pas un redémarrage', () => {
    expect(sameBoot('t:1000000', 't:1000045')).toBe(true);
    expect(sameBoot('t:1000000', 't:1000300')).toBe(false);
    expect(sameBoot('abc', 'abc')).toBe(true);
    expect(sameBoot('abc', 'def')).toBe(false);
  });

  it('garde la prudence pour un verrou sans identifiant', () => {
    expect(sameBoot('', 't:1000000')).toBe(true);
  });
});
