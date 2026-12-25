import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { isNewer, type FetchRelease } from '../../apps/server/src/update';
import { version } from '../../package.json';
import { startApp, type TestApp } from './helpers';

describe('comparaison des versions', () => {
  it('compare les nombres et non le texte', () => {
    expect(isNewer('v0.10.0', '0.9.3')).toBe(true);
    expect(isNewer('1.0.0', '1.0.0')).toBe(false);
    expect(isNewer('v0.9.9', '1.0.0')).toBe(false);
    expect(isNewer('nocturne', '1.0.0')).toBeNull();
  });
});

describe('vérification de mise à jour', () => {
  let t: TestApp;
  let release: FetchRelease;
  beforeAll(async () => {
    t = await startApp({}, true, () => release());
  });
  afterAll(() => t.stop());

  it('est réservée aux administrateurs', async () => {
    expect((await t.anon('GET', '/api/update')).status).toBe(401);
    expect((await (await t.addUser('ecriture'))('GET', '/api/update')).status).toBe(403);
  });
  it('signale l’absence de Release', async () => {
    release = async () => null;
    expect((await t.admin('GET', '/api/update')).body).toEqual({ current: version, latest: null });
  });
  it('signale une version plus récente et n’accepte qu’un lien vers le dépôt', async () => {
    release = async () => ({ tag_name: 'v99.0.0', body: 'Nouveautés', html_url: 'https://exemple.ca/piege' });
    expect((await t.admin('GET', '/api/update')).body.latest).toMatchObject({ version: 'v99.0.0', name: 'v99.0.0', notes: 'Nouveautés', newer: true, url: 'https://github.com/Ordi-Logic/OlogicWeb/releases' });
  });
  it('explique une panne du réseau', async () => {
    release = async () => { throw new TypeError('fetch failed'); };
    const res = await t.admin('GET', '/api/update');
    expect(res.status).toBe(502);
    expect(res.body.error).toContain('Impossible de joindre GitHub');
  });
});
