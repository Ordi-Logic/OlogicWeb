import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { licenseKey, testKeys } from '../license';
import { startApp, type TestApp } from './helpers';

let t: TestApp;
let editor: Awaited<ReturnType<TestApp['addUser']>>;
/** Ce que le faux serveur de licences reçoit et répond. */
const sent: { url: string; body: Record<string, unknown> }[] = [];
let answer: () => Response;
const fetchLicense = (async (url: string, init: RequestInit) => {
  sent.push({ url, body: JSON.parse(String(init.body)) });
  return answer();
}) as unknown as typeof fetch;

beforeAll(async () => {
  t = await startApp({ LICENSE_SERVER_URL: 'https://licences.test/' }, true, undefined, undefined, { publicKey: testKeys.publicKey, fetch: fetchLicense });
  editor = await t.addUser('ecriture');
});
afterAll(() => t.stop());
beforeEach(async () => {
  sent.length = 0;
  answer = () => new Response(null, { status: 204 });
  await t.admin('DELETE', '/api/license');
});

const activate = async (overrides: object = {}) => expect((await t.admin('PUT', '/api/license', { key: licenseKey(overrides) })).status).toBe(200);
const activity = (values: object = {}) => ({ title: 'Sortie', date: '2030-06-10', open: true, access: 'public', ...values });
const member = (email: string) => ({ name: 'Membre', email, password: 'motdepasse-test', role: 'membre' });

describe('licence', () => {
  it('donne l’identifiant et la clé aux seuls administrateurs', async () => {
    expect((await t.admin('GET', '/api/license')).body).toMatchObject({ enforced: true, edition: 'community', hasKey: false, telemetry: true });
    expect((await editor('GET', '/api/license')).body).toEqual({ enforced: true, edition: 'community', reason: null, features: [] });
    expect((await editor('PUT', '/api/license', { key: licenseKey() })).status).toBe(403);
    expect((await t.anon('GET', '/api/license')).status).toBe(401);
  });

  it('refuse une clé invalide et ne montre rien de la licence dans les données', async () => {
    expect((await t.admin('PUT', '/api/license', { key: 'OLOGICWEB-V1.abc.def' })).status).toBe(400);
    expect((await t.admin('GET', '/api/db')).body.map((c: { name: string }) => c.name)).not.toContain('license');
    expect((await t.admin('GET', '/api/db/license')).status).not.toBe(200);
  });

  it('verrouille les fonctions Pro sans licence et les ouvre avec', async () => {
    const pro = [
      () => t.admin('POST', '/api/users', member(`m${Math.random().toString(36).slice(2)}@test.ca`)),
      () => t.admin('PUT', '/api/google-calendar', { url: 'adresse' }),
      () => t.admin('POST', '/api/mailings', { subject: 'a', text: 'b', audience: { type: 'members' } }),
      () => t.admin('POST', '/api/activities', activity({ maxPersons: 4 })),
    ];
    for (const call of pro) expect((await call()).status).toBe(403);
    expect((await t.admin('POST', '/api/activities', activity())).status).toBe(200);
    expect((await t.anon('GET', '/')).body).toContain('Propulsé par OlogicWeb');
    await activate();
    for (const call of pro) expect((await call()).status).not.toBe(403);
    expect((await t.anon('GET', '/')).body).not.toContain('Propulsé par OlogicWeb');
  });

  it('garde les réglages Pro d’une activité quand la licence part, sans les appliquer', async () => {
    await activate();
    const made = (await t.admin('POST', '/api/activities', activity({ title: 'Groupe', maxPersons: 4 }))).body;
    expect((await t.anon('GET', `/activite/${made._id}`)).body).toContain('name="persons"');
    await t.admin('DELETE', '/api/license');
    expect((await t.anon('GET', `/activite/${made._id}`)).body).not.toContain('name="persons"');
    const saved = await t.admin('PUT', `/api/activities/${made._id}`, { ...made, place: 'Hangar' });
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    expect(saved.body.maxPersons).toBe(4);
  });

  it('annonce l’instance sans rien dire du site, et enregistre la clé reçue', async () => {
    await t.admin('POST', '/api/license/checkin');
    expect(sent[0]!.url).toBe('https://licences.test/api/v1/instances/checkin');
    expect(Object.keys(sent[0]!.body).sort()).toEqual(['hardware', 'installType', 'instanceId', 'license', 'product', 'schema', 'version']);
    const key = licenseKey();
    answer = () => Response.json({ license: key });
    expect((await t.admin('POST', '/api/license/checkin')).body).toMatchObject({ edition: 'pro', hasKey: true, checkinFailed: false });
    await t.admin('POST', '/api/license/checkin');
    expect(sent.at(-1)!.body.license).toEqual({ key, state: 'pro' });
  });

  it('ne perd pas la licence quand le serveur échoue ou répond n’importe quoi', async () => {
    await activate();
    answer = () => Response.json({ license: 'OLOGICWEB-V1.faux.faux' });
    expect((await t.admin('POST', '/api/license/checkin')).body).toMatchObject({ edition: 'pro' });
    answer = () => { throw new Error('hors ligne'); };
    expect((await t.admin('POST', '/api/license/checkin')).body).toMatchObject({ edition: 'pro', checkinFailed: true });
  });

  it('ne remplace pas une clé par une plus ancienne', async () => {
    await activate({ licensedTo: 'Récente', issuedAt: '2026-12-20T00:00:00.000Z' });
    answer = () => Response.json({ license: licenseKey({ licensedTo: 'Ancienne', issuedAt: '2026-01-01T00:00:00.000Z' }) });
    expect((await t.admin('POST', '/api/license/checkin')).body.licensedTo).toBe('Récente');
  });

  it('coupe l’envoi depuis l’administration', async () => {
    expect((await t.admin('PUT', '/api/license/telemetry', { enabled: false })).body.telemetry).toBe(false);
  });
});
