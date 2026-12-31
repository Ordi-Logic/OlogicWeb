import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PASSWORD, startApp, type TestApp } from './helpers';

let t: TestApp;
type Client = TestApp['admin'];
const clients: Record<string, Client> = {};
beforeAll(async () => {
  t = await startApp();
  clients.anonyme = t.anon;
  for (const role of ROLES_TESTED) clients[role] = await t.addUser(role);
  clients.admin = t.admin;
});
afterAll(() => t.stop());

const ROLES_TESTED = ['lecture', 'web', 'boutique', 'remise', 'activites', 'presences'] as const;
const EVERYONE = ['anonyme', ...ROLES_TESTED, 'admin'];
/** Qui, en plus de l'administrateur, passe chaque contrôle : écrit en clair pour ne pas répéter le code testé. */
const ALLOWED = {
  lecture: ['lecture', 'web'],
  web: ['web'],
  boutique: ['boutique'],
  remise: ['boutique', 'remise'],
  activites: ['activites'],
  presences: ['activites', 'presences'],
  modules: ['lecture', 'web', 'boutique', 'activites'],
  lectureBoutique: ['lecture', 'web', 'boutique'],
  lectureActivites: ['lecture', 'web', 'activites'],
  gestionnaires: ['web', 'boutique', 'activites'],
  compte: [...ROLES_TESTED],
  admin: [],
} satisfies Record<string, readonly string[]>;
type Level = keyof typeof ALLOWED;
type Row = [Level, 'GET' | 'POST' | 'PUT' | 'DELETE', string];

const reads = (level: Level, urls: string[]) => urls.map((u): Row => [level, 'GET', u]);
const writes = (level: Level, names: string[]) => names.flatMap((r): Row[] => [[level, 'POST', `/api/${r}`], [level, 'PUT', `/api/${r}/zz`], [level, 'DELETE', `/api/${r}/zz`]]);

/** Les identifiants inexistants évitent de modifier le site. */
const MATRIX: Row[] = [
  ...reads('lecture', ['/api/pages', '/api/pages/zz', '/api/pages/zz/preview', '/api/pages/zz/revisions', '/api/editor/context', '/api/themes', '/api/menus', '/api/forms', '/api/templates', '/api/templates/builtin', '/api/contentTypes', '/api/entries', '/api/dataSources', '/api/posts', '/api/posts/zz/revisions', '/api/posts/zz/revisions/yy', '/api/data/fields/zz', '/api/trash', '/api/stats', '/api/check', '/api/redirects']),
  ...reads('modules', ['/api/settings', '/api/media', '/api/media/usage', '/api/media-folders', '/api/license', '/api/mail']),
  ...reads('lectureBoutique', ['/api/products', '/api/products/zz', '/api/shop/settings', '/api/shop/stock', '/api/promos']),
  ...reads('lectureActivites', ['/api/activities', '/api/activities/zz', '/api/registrations/counts']),
  ['web', 'POST', '/api/pages'], ['web', 'PUT', '/api/pages/zz'], ['web', 'DELETE', '/api/pages/zz'], ['web', 'POST', '/api/pages/zz/publish'], ['web', 'POST', '/api/pages/zz/unpublish'], ['web', 'POST', '/api/pages/zz/restore/yy'],
  ...writes('web', ['menus', 'categories', 'forms', 'polls', 'posts', 'entries', 'templates', 'blockTemplates']),
  ['gestionnaires', 'POST', '/api/media'], ['web', 'PUT', '/api/media/zz'], ['web', 'DELETE', '/api/media/zz'], ['web', 'POST', '/api/media-folders'],
  ['web', 'GET', '/api/forms/zz/submissions'], ['web', 'GET', '/api/forms/zz/submissions.csv'], ['web', 'DELETE', '/api/submissions/zz'], ['web', 'GET', '/api/polls/zz/results'], ['web', 'DELETE', '/api/trash/zz'], ['web', 'GET', '/api/export?scope=forms&id=zz'],
  ['boutique', 'GET', '/api/export?scope=products&id=zz'],
  ...writes('boutique', ['products', 'promos']),
  ...reads('boutique', ['/api/orders', '/api/orders/zz', '/api/orders.csv', '/api/shop/pay', '/api/shop/report']),
  ['boutique', 'PUT', '/api/shop/settings'], ['boutique', 'PUT', '/api/shop/pay/stripe'], ['boutique', 'DELETE', '/api/orders/zz'],
  ...reads('remise', ['/api/handout', '/api/handout/zz']),
  ...writes('activites', ['activities']),
  ...reads('activites', ['/api/activities/zz/registrations', '/api/attendance-report']),
  ['activites', 'DELETE', '/api/registrations/zz'],
  ...reads('presences', ['/api/attendance', '/api/attendance/zz']),
  ['compte', 'POST', '/api/auth/totp/setup'], ['compte', 'POST', '/api/auth/totp/enable'], ['compte', 'POST', '/api/auth/totp/disable'],
  ...writes('admin', ['themes', 'contentTypes', 'dataSources']),
  ['admin', 'PUT', '/api/settings'], ['admin', 'GET', '/api/users'], ['admin', 'POST', '/api/users'], ['admin', 'PUT', '/api/users/zz'], ['admin', 'DELETE', '/api/users/zz/totp'], ['admin', 'DELETE', '/api/users/zz'], ['admin', 'POST', '/api/mail/test'], ['admin', 'GET', '/api/full-backup'], ['admin', 'POST', '/api/data/test'], ['admin', 'GET', '/api/mailings'],
  ['admin', 'GET', '/api/db'], ['admin', 'GET', '/api/db/pages'], ['admin', 'POST', '/api/db/pages'], ['admin', 'PUT', '/api/db/pages'], ['admin', 'DELETE', '/api/db/pages'],
  ['admin', 'GET', '/api/export?scope=site'], ['admin', 'GET', '/api/export?scope=dataSources&id=zz'], ['admin', 'GET', '/api/export?scope=pages'], ['admin', 'POST', '/api/import'], ['admin', 'POST', '/api/import/preview'], ['admin', 'GET', '/api/backups'], ['admin', 'GET', '/api/backups/zz'], ['admin', 'POST', '/api/backups/zz/restore'], ['admin', 'POST', '/api/backups'],
];

describe('matrice des droits', () => {
  it.each(MATRIX)('%s : %s %s', async (needed, method, url) => {
    for (const who of EVERYONE) {
      const { status } = await clients[who](method, url, method === 'GET' || method === 'DELETE' ? undefined : {});
      if (who === 'anonyme') expect(status, who).toBe(401);
      else if (who !== 'admin' && !(ALLOWED[needed] as readonly string[]).includes(who)) expect(status, who).toBe(403);
      // 402 : la fonction demande le Pro, ce qui est vérifié après le rôle.
      else expect([200, 400, 402, 404, 406, 409, 415], `${who} ${status}`).toContain(status);
    }
  });
});

describe('rôles cumulés', () => {
  it('additionne les accès et retire ce qui est déjà inclus', async () => {
    const both = await t.addUser('boutique', 'remise', 'presences');
    expect((await both('GET', '/api/auth/me')).body.user.roles).toEqual(['boutique', 'presences']);
    for (const url of ['/api/orders', '/api/handout', '/api/attendance']) expect((await both('GET', url)).status, url).not.toBe(403);
    expect((await both('GET', '/api/pages')).status).toBe(403);
  });
  it('refuse un compte sans rôle, et oublie « membre » à côté d’un autre', async () => {
    const body = { name: 'R', email: 'r@test.ca', password: PASSWORD };
    expect((await t.admin('POST', '/api/users', { ...body, roles: [] })).status).toBe(400);
    expect((await t.admin('POST', '/api/users', { ...body, roles: ['membre', 'lecture'] })).body.roles).toEqual(['lecture']);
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
    const { body: second } = await t.admin('POST', '/api/users', { name: 'B', email: 'b@test.ca', password: PASSWORD, roles: ['admin'] });
    const me = (await t.admin('GET', '/api/auth/me')).body.user;
    const down = (u: { _id: string; name: string; email: string }) => t.admin('PUT', `/api/users/${u._id}`, { name: u.name, email: u.email, roles: ['lecture'] });
    const results = await Promise.all([down(second), down(me)]);
    // Le second refus est 403 si le demandeur a perdu son rôle avant le contrôle de sa propre demande.
    const [done, refused] = results.map((r) => r.status).sort();
    expect(done).toBe(200);
    expect([403, 409]).toContain(refused);
    expect(await t.store.users.countDocuments({ roles: 'admin' })).toBe(1);
    await t.store.users.updateOne({ _id: me._id }, { $set: { roles: ['admin'] } });
  });
  it('un changement de rôle ou de mot de passe agit tout de suite', async () => {
    const { body: u } = await t.admin('POST', '/api/users', { name: 'C', email: 'c@test.ca', password: PASSWORD, roles: ['web'] });
    const c = await t.login('c@test.ca');
    expect((await c('POST', '/api/menus', { name: 'M' })).status).toBe(200);
    await t.admin('PUT', `/api/users/${u._id}`, { name: 'C', email: 'c@test.ca', roles: ['lecture'] });
    expect((await c('POST', '/api/menus', { name: 'M' })).status).toBe(403);
    await t.admin('PUT', `/api/users/${u._id}`, { name: 'C', email: 'c@test.ca', roles: ['lecture'], password: 'nouveau-mot-de-passe' });
    expect((await c('GET', '/api/menus')).status).toBe(401);
  });
  it('limite les tentatives de connexion', async () => {
    const codes = [];
    for (let i = 0; i < 12; i++) codes.push((await t.anon('POST', '/api/auth/login', { email: 'admin@test.ca', password: 'non' })).status);
    expect(codes).toContain(401);
    expect(codes.at(-1)).toBe(429);
  });
});
