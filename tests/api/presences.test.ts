import { PRO_FEATURES } from '@ologic/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Mail } from '../../apps/server/src/mail';
import { licenseKey, testKeys } from '../license';
import { startApp, type TestApp } from './helpers';

let t: TestApp;
const mails: Mail[] = [];
beforeAll(async () => void (t = await startApp({ PUBLIC_URL: 'https://site.test' }, true, undefined, async (mail) => void mails.push(mail))));
afterAll(() => t.stop());

const today = new Date().toISOString().slice(0, 10);
const activity = async (values: Record<string, unknown> = {}) => (await t.admin('POST', '/api/activities', { title: 'Corvée', date: today, access: 'public', ...values })).body as { _id: string };
let n = 0;
async function register(activityId: string, values: Record<string, unknown> = {}) {
  const doc = { _id: `r${++n}`, activityId, name: `Personne ${n}`, email: `p${n}@test.ca`, status: 'confirmed' as const, lang: 'fr' as const, createdAt: new Date().toISOString(), ...values };
  await t.store.registrations.insertOne(doc);
  return doc;
}
const sheet = async (id: string) => (await t.admin('GET', `/api/attendance/${id}`)).body;

describe('présences', () => {
  it('note les personnes venues, admet l’attente et ajoute sur place, même complet', async () => {
    const a = await activity({ capacity: 3, maxPersons: 3 });
    const group = await register(a._id, { persons: 3, note: 'secret' });
    const waiting = await register(a._id, { status: 'waiting' });
    const mark = (id: string, attended: number) => t.admin('PUT', `/api/attendance/${a._id}/${id}`, { attended });

    expect((await mark(group._id, 4)).status).toBe(400);
    expect((await mark(group._id, 2)).body).toMatchObject({ attended: 2, persons: 3 });
    expect((await mark(waiting._id, 1)).body).toMatchObject({ status: 'confirmed', attended: 1 });
    expect((await t.admin('PUT', `/api/attendance/${a._id}/absent`, { attended: 1 })).status).toBe(404);
    const walkIn = await t.admin('POST', `/api/attendance/${a._id}`, { name: 'Zoé', persons: 2 });
    expect(walkIn.body).toMatchObject({ walkIn: true, attended: 2, email: '' });
    expect((await t.admin('POST', `/api/attendance/${a._id}`, { name: 'Double', email: group.email })).status).toBe(409);

    const found = await sheet(a._id);
    expect(found.activity).toMatchObject({ registered: 4, present: 5 });
    expect(JSON.stringify(found)).not.toContain('secret');
    // Seul un ajout sur place s'efface à la porte.
    expect((await t.admin('DELETE', `/api/attendance/${a._id}/${group._id}`)).status).toBe(404);
    expect((await t.admin('DELETE', `/api/attendance/${a._id}/${walkIn.body._id}`)).status).toBe(200);
    expect((await sheet(a._id)).activity.present).toBe(3);
  });

  it('ajoute une personne à la fois sans perdre celles d’une autre porte', async () => {
    const a = await activity({ maxPersons: 3 });
    const group = await register(a._id, { persons: 3 });
    const add = (n: number) => t.admin('PUT', `/api/attendance/${a._id}/${group._id}`, { add: n });
    const both = await Promise.all([add(1), add(1)]);
    expect(both.map((r) => r.body.attended).sort()).toEqual([1, 2]);
    expect((await add(5)).body.attended).toBe(3);
    expect((await add(-9)).body.attended).toBe(0);
    expect((await t.admin('PUT', `/api/attendance/${a._id}/${group._id}`, {})).status).toBe(400);
  });

  it('ne liste que les activités avec inscription ouverte ou des inscrits', async () => {
    const open = await activity();
    const closed = await activity({ open: false });
    const registered = await activity({ open: false });
    await register(registered._id);
    const ids = ((await t.admin('GET', '/api/attendance')).body as { _id: string }[]).map((a) => a._id);
    expect(ids).toEqual(expect.arrayContaining([open._id, registered._id]));
    expect(ids).not.toContain(closed._id);
  });

  it('n’ajoute personne avant le jour de l’activité', async () => {
    const a = await activity({ date: '2099-01-01' });
    expect((await t.admin('POST', `/api/attendance/${a._id}`, { name: 'Tôt' })).status).toBe(409);
    expect((await sheet(a._id)).started).toBe(false);
  });

  it('est ouvert à la porte, fermé à la lecture et au public', async () => {
    const a = await activity();
    const r = await register(a._id);
    const door = await t.addUser('presences');
    const reader = await t.addUser('lecture');
    expect((await door('PUT', `/api/attendance/${a._id}/${r._id}`, { attended: 1 })).status).toBe(200);
    expect((await door('GET', '/api/attendance')).status).toBe(200);
    expect((await door('GET', '/api/attendance-report')).status).toBe(403);
    expect((await reader('GET', `/api/attendance/${a._id}`)).status).toBe(403);
    expect((await t.anon('GET', `/api/attendance/${a._id}`)).status).toBe(401);
  });

  it('donne le code d’entrée par le lien du courriel', async () => {
    const a = await activity({ date: '2099-02-01' });
    await t.admin('POST', `/activite/${a._id}`, {});
    await new Promise((done) => setTimeout(done, 50));
    const link = /https:\/\/site\.test(\/activite\/billet\?jeton=\S+)/.exec(mails.at(-1)!.text)![1]!;
    const page = await t.anon('GET', link);
    expect(page.body).toContain('data:image/png;base64,');
    expect((await t.anon('GET', '/activite/billet?jeton=faux')).status).toBe(410);
  });

  it('fait le rapport d’une période et ses exports', async () => {
    const a = await activity({ title: 'Bilan', date: '2020-05-01' });
    await register(a._id, { persons: 4, attended: 3, name: 'Famille' });
    await register(a._id, { status: 'waiting' });
    await register(a._id, { walkIn: true, attended: 1, email: '' });
    const query = 'from=2020-01-01&to=2020-12-31';
    const report = (await t.admin('GET', `/api/attendance-report?${query}`)).body;
    expect(report.rows).toEqual([{ _id: a._id, title: 'Bilan', date: '2020-05-01', registered: 4, present: 3, absent: 1, walkIns: 1 }]);
    expect(report.people).toBeUndefined();
    const single = (await t.admin('GET', `/api/attendance-report?${query}&activity=${a._id}`)).body;
    expect(single.people).toHaveLength(2);
    const csv = await t.admin('GET', `/api/attendance-report.csv?${query}&activity=${a._id}`);
    expect(csv.body).toContain('"Famille"');
    expect(csv.body).toContain('"75 %"');
    expect((await t.admin('GET', `/api/attendance-report.pdf?${query}`)).headers['content-type']).toBe('application/pdf');
  });
});

describe('présences sans le Pro', () => {
  it('les refuse et n’envoie pas de code d’entrée', async () => {
    const free = await startApp({ PUBLIC_URL: 'https://site.test', LICENSE_SERVER_URL: 'https://licences.test/' }, true, undefined, undefined, { publicKey: testKeys.publicKey });
    try {
      for (const url of ['/api/attendance', '/api/attendance-report']) expect((await free.admin('GET', url)).status, url).toBe(403);
      expect((await free.admin('PUT', '/api/license', { key: licenseKey({ features: PRO_FEATURES }) })).status).toBe(200);
      expect((await free.admin('GET', '/api/attendance')).status).toBe(200);
    } finally {
      await free.stop();
    }
  });
});
