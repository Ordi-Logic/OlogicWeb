import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PASSWORD, startApp, type TestApp } from './helpers';

let t: TestApp;
type Client = TestApp['admin'];
const clients: Record<string, Client> = {};
beforeAll(async () => {
  t = await startApp();
  clients.anonyme = t.anon;
  clients.lecture = await t.addUser('lecture');
  clients.ecriture = await t.addUser('ecriture');
  clients.admin = t.admin;
});
afterAll(() => t.stop());

/** Niveau minimal attendu pour chaque route. Les identifiants inexistants évitent de modifier le site. */
const MATRIX: [string, 'GET' | 'POST' | 'PUT' | 'DELETE', string][] = [
  ...['/api/pages', '/api/pages/zz', '/api/pages/zz/preview', '/api/pages/zz/revisions', '/api/editor/context', '/api/settings', '/api/media', '/api/themes', '/api/menus', '/api/forms', '/api/templates', '/api/templates/builtin', '/api/contentTypes', '/api/entries', '/api/dataSources', '/api/posts', '/api/posts/zz/revisions', '/api/posts/zz/revisions/yy', '/api/data/fields/zz'].map((u): [string, 'GET', string] => ['lecture', 'GET', u]),
  ['ecriture', 'POST', '/api/pages'], ['ecriture', 'PUT', '/api/pages/zz'], ['ecriture', 'DELETE', '/api/pages/zz'], ['ecriture', 'POST', '/api/pages/zz/publish'], ['ecriture', 'POST', '/api/pages/zz/unpublish'], ['ecriture', 'POST', '/api/pages/zz/restore/yy'],
  ...['menus', 'forms', 'posts', 'entries', 'templates'].flatMap((r): [string, 'POST' | 'PUT' | 'DELETE', string][] => [['ecriture', 'POST', `/api/${r}`], ['ecriture', 'PUT', `/api/${r}/zz`], ['ecriture', 'DELETE', `/api/${r}/zz`]]),
  ['ecriture', 'POST', '/api/media'], ['ecriture', 'DELETE', '/api/media/zz'], ['ecriture', 'GET', '/api/forms/zz/submissions'], ['ecriture', 'GET', '/api/forms/zz/submissions.csv'], ['ecriture', 'DELETE', '/api/submissions/zz'], ['ecriture', 'GET', '/api/export?scope=forms&id=zz'],
  ...['themes', 'contentTypes', 'dataSources'].flatMap((r): [string, 'POST' | 'PUT' | 'DELETE', string][] => [['admin', 'POST', `/api/${r}`], ['admin', 'PUT', `/api/${r}/zz`], ['admin', 'DELETE', `/api/${r}/zz`]]),
  ['admin', 'PUT', '/api/settings'], ['admin', 'GET', '/api/users'], ['admin', 'POST', '/api/users'], ['admin', 'PUT', '/api/users/zz'], ['admin', 'DELETE', '/api/users/zz/totp'], ['lecture', 'POST', '/api/auth/totp/setup'], ['admin', 'POST', '/api/mail/test'], ['admin', 'GET', '/api/full-backup'], ['lecture', 'POST', '/api/auth/totp/enable'], ['lecture', 'POST', '/api/auth/totp/disable'], ['admin', 'DELETE', '/api/users/zz'], ['admin', 'POST', '/api/data/test'],
  ['admin', 'GET', '/api/db'], ['admin', 'GET', '/api/db/pages'], ['admin', 'POST', '/api/db/pages'], ['admin', 'PUT', '/api/db/pages'], ['admin', 'DELETE', '/api/db/pages'],
  ['admin', 'GET', '/api/export?scope=site'], ['admin', 'GET', '/api/export?scope=dataSources&id=zz'], ['admin', 'GET', '/api/export?scope=pages'], ['admin', 'POST', '/api/import'], ['admin', 'POST', '/api/import/preview'], ['admin', 'GET', '/api/backups'], ['admin', 'GET', '/api/backups/zz'], ['admin', 'POST', '/api/backups/zz/restore'], ['admin', 'POST', '/api/backups'],
];
const ORDER = ['anonyme', 'lecture', 'ecriture', 'admin'];

describe('matrice des droits', () => {
  it.each(MATRIX)('%s : %s %s', async (needed, method, url) => {
    for (const who of ORDER) {
      const { status } = await clients[who](method, url, method === 'GET' || method === 'DELETE' ? undefined : {});
      if (who === 'anonyme') expect(status, who).toBe(401);
      else if (ORDER.indexOf(who) < ORDER.indexOf(needed)) expect(status, who).toBe(403);
      else expect([200, 400, 404, 406, 409, 415], `${who} ${status}`).toContain(status);
    }
  });
});

describe('sessions et comptes', () => {
  it('exige le jeton, puis ferme l’installation', async () => {
    const fresh = await startApp({}, false);
    try {
      const body = { siteName: 'S', name: 'A', email: 'a@b.ca', password: PASSWORD };
      expect((await fresh.anon('GET', '/')).status).toBe(302);
      expect((await fresh.anon('POST', '/api/setup', { ...body, token: 'faux' })).status).toBe(403);
      expect(await fresh.store.users.countDocuments()).toBe(0);
      expect((await fresh.anon('POST', '/api/setup', { ...body, token: fresh.token() })).status).toBe(200);
      expect((await fresh.anon('POST', '/api/setup', { ...body, email: 'b@b.ca', token: fresh.token() })).status).toBe(403);
    } finally {
      await fresh.stop();
    }
  });
  it('refuse une origine étrangère', async () => {
    const res = await t.app.inject({ method: 'POST', url: '/api/auth/logout', headers: { origin: 'https://mechant.example', host: 'site.ca' } });
    expect(res.statusCode).toBe(403);
    expect((await t.app.inject({ method: 'POST', url: '/api/auth/logout', headers: { origin: 'https://site.ca', host: 'site.ca' } })).statusCode).toBe(200);
  });
  it('ne divulgue jamais l’empreinte du mot de passe', async () => {
    expect(JSON.stringify((await t.admin('GET', '/api/users')).body)).not.toContain('argon2');
    expect(JSON.stringify((await t.admin('GET', '/api/db/users')).body)).not.toContain('argon2');
  });
  it('garde au moins un administrateur, même en cas de demandes simultanées', async () => {
    const { body: second } = await t.admin('POST', '/api/users', { name: 'B', email: 'b@test.ca', password: PASSWORD, role: 'admin' });
    const me = (await t.admin('GET', '/api/auth/me')).body.user;
    const down = (u: { _id: string; name: string; email: string }) => t.admin('PUT', `/api/users/${u._id}`, { name: u.name, email: u.email, role: 'lecture' });
    const results = await Promise.all([down(second), down(me)]);
    // Le second refus est 403 si le demandeur a perdu son rôle avant le contrôle de sa propre demande.
    const [done, refused] = results.map((r) => r.status).sort();
    expect(done).toBe(200);
    expect([403, 409]).toContain(refused);
    expect(await t.store.users.countDocuments({ role: 'admin' })).toBe(1);
    await t.store.users.updateOne({ _id: me._id }, { $set: { role: 'admin' } });
  });
  it('un changement de rôle ou de mot de passe agit tout de suite', async () => {
    const { body: u } = await t.admin('POST', '/api/users', { name: 'C', email: 'c@test.ca', password: PASSWORD, role: 'ecriture' });
    const c = await t.login('c@test.ca');
    expect((await c('POST', '/api/menus', { name: 'M' })).status).toBe(200);
    await t.admin('PUT', `/api/users/${u._id}`, { name: 'C', email: 'c@test.ca', role: 'lecture' });
    expect((await c('POST', '/api/menus', { name: 'M' })).status).toBe(403);
    await t.admin('PUT', `/api/users/${u._id}`, { name: 'C', email: 'c@test.ca', role: 'lecture', password: 'nouveau-mot-de-passe' });
    expect((await c('GET', '/api/menus')).status).toBe(401);
  });
  it('limite les tentatives de connexion', async () => {
    const codes = [];
    for (let i = 0; i < 12; i++) codes.push((await t.anon('POST', '/api/auth/login', { email: 'admin@test.ca', password: 'non' })).status);
    expect(codes).toContain(401);
    expect(codes.at(-1)).toBe(429);
  });
});
