import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApp, type TestApp } from './helpers';

let t: TestApp;
beforeAll(async () => { t = await startApp(); });
afterAll(async () => { await t.stop(); });

const later = () => new Promise((r) => setTimeout(r, 5));

describe('enregistrements concurrents', () => {
  it('refuse d’écraser un contenu modifié depuis son ouverture', async () => {
    const opened = (await t.admin('POST', '/api/menus', { name: 'Pied' })).body;
    await later();
    const theirs = await t.admin('PUT', `/api/menus/${opened._id}`, { ...opened, name: 'Leur nom' });
    expect(theirs.status).toBe(200);

    const mine = await t.admin('PUT', `/api/menus/${opened._id}`, { ...opened, name: 'Mon nom' });
    expect(mine.status).toBe(409);
    expect(mine.body.details).toEqual({ updatedAt: theirs.body.updatedAt });
    expect((await t.admin('GET', `/api/menus/${opened._id}`)).body.name).toBe('Leur nom');

    const forced = await t.admin('PUT', `/api/menus/${opened._id}`, { ...opened, name: 'Mon nom', updatedAt: mine.body.details.updatedAt });
    expect(forced.status).toBe(200);
  });

  it('ne laisse passer qu’un de deux enregistrements simultanés', async () => {
    const opened = (await t.admin('POST', '/api/menus', { name: 'Course' })).body;
    await later();
    const results = await Promise.all(['A', 'B'].map((name) => t.admin('PUT', `/api/menus/${opened._id}`, { ...opened, name })));
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
  });

  it('ne contrôle pas un client qui n’envoie pas la date', async () => {
    const opened = (await t.admin('POST', '/api/menus', { name: 'Libre' })).body;
    await later();
    await t.admin('PUT', `/api/menus/${opened._id}`, { ...opened, name: 'Un' });
    const body = { ...opened, updatedAt: undefined };
    expect((await t.admin('PUT', `/api/menus/${opened._id}`, { ...body, name: 'Deux' })).status).toBe(200);
  });

  it('protège aussi les réglages', async () => {
    const first = (await t.admin('PUT', '/api/settings', { siteName: 'Un' })).body;
    await later();
    await t.admin('PUT', '/api/settings', { siteName: 'Deux' });
    expect((await t.admin('PUT', '/api/settings', { ...first, siteName: 'Trois' })).status).toBe(409);
    expect((await t.admin('GET', '/api/settings')).body.siteName).toBe('Deux');
  });
});
