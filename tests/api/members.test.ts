import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Mail } from '../../apps/server/src/mail';
import { PASSWORD, startApp, type TestApp } from './helpers';

let t: TestApp;
const sent: Mail[] = [];
beforeAll(async () => {
  t = await startApp({ PUBLIC_URL: 'https://exemple.test' }, true, undefined, async (mail) => void sent.push(mail));
});
afterAll(() => t.stop());
beforeEach(() => void (sent.length = 0));

/** Envoi d'un formulaire HTML, comme un navigateur sans JavaScript. */
const post = async (url: string, fields: Record<string, string>, cookie = '') => {
  const res = await t.app.inject({ method: 'POST', url, payload: new URLSearchParams(fields).toString(), headers: { 'content-type': 'application/x-www-form-urlencoded', ...(cookie ? { cookie } : {}) } });
  return { status: res.statusCode, body: res.body, location: res.headers.location, cookie: String([res.headers['set-cookie']].flat()[0] ?? '').split(';')[0] };
};
const get = async (url: string, cookie = '') => {
  const res = await t.app.inject({ method: 'GET', url, headers: cookie ? { cookie } : {} });
  return { status: res.statusCode, body: res.body, headers: res.headers };
};
const login = (email: string, password = PASSWORD, suite = '') => post('/espace-membre/connexion', { email, password, suite });
const openRegistration = async (open: boolean) => expect((await t.admin('PUT', '/api/settings', { registration: open })).status).toBe(200);
const tokenFrom = (mail: Mail) => /jeton=([\w-]+)/.exec(mail.text)![1];

describe('inscription', () => {
  it('reste fermée tant que le réglage est désactivé', async () => {
    expect((await get('/espace-membre/inscription')).status).toBe(404);
    expect((await post('/espace-membre/inscription', { name: 'Zoé', email: 'zoe@exemple.test' })).status).toBe(404);
  });

  it('demande la confirmation du courriel, puis l’approbation', async () => {
    await openRegistration(true);
    expect((await post('/espace-membre/inscription', { name: 'Zoé', email: 'Zoe@exemple.test' })).status).toBe(200);
    await expect.poll(() => sent.length).toBe(1);
    expect(sent[0].to).toBe('zoe@exemple.test');
    expect(sent[0].text).toContain('https://exemple.test/espace-membre/confirmer?jeton=');
    const jeton = tokenFrom(sent[0]);
    sent.length = 0;

    expect((await get(`/espace-membre/confirmer?jeton=${jeton}`)).status).toBe(200);
    expect((await post('/espace-membre/confirmer', { jeton, password: PASSWORD, again: 'autre chose' })).status).toBe(400);
    expect((await post('/espace-membre/confirmer', { jeton, password: PASSWORD, again: PASSWORD })).status).toBe(200);
    // Le lien ne sert qu'une fois.
    expect((await post('/espace-membre/confirmer', { jeton, password: PASSWORD, again: PASSWORD })).status).toBe(410);
    await expect.poll(() => sent.map((m) => m.to)).toEqual(['admin@test.ca']);

    const waiting = await login('zoe@exemple.test');
    expect(waiting.status).toBe(403);
    expect(waiting.cookie).toBe('');
    const user = (await t.admin('GET', '/api/users')).body.find((u: { email: string }) => u.email === 'zoe@exemple.test');
    expect(user).toMatchObject({ roles: ['membre'], status: 'pending' });
    sent.length = 0;
    expect((await t.admin('POST', `/api/users/${user._id}/approve`)).body.status).toBe('active');
    expect((await t.admin('POST', `/api/users/${user._id}/approve`)).status).toBe(409);
    await expect.poll(() => sent.map((m) => m.to)).toEqual(['zoe@exemple.test']);
    expect((await login('zoe@exemple.test')).status).toBe(303);
  });

  it('répond de la même façon pour une adresse connue et ne change pas le compte', async () => {
    const before = await t.store.users.findOne({ email: 'admin@test.ca' });
    expect((await post('/espace-membre/inscription', { name: 'Intrus', email: 'admin@test.ca' })).body).toContain('Consultez vos courriels');
    await expect.poll(() => sent.length).toBe(1);
    expect(sent[0].text).not.toContain('jeton=');
    expect(await t.store.users.findOne({ email: 'admin@test.ca' })).toEqual(before);
  });

  it('refuse un lien expiré', async () => {
    await post('/espace-membre/inscription', { name: 'Léa', email: 'lea@exemple.test' });
    await expect.poll(() => sent.length).toBe(1);
    const user = (await t.store.users.findOne({ email: 'lea@exemple.test' }))!;
    await t.store.users.updateOne({ _id: user._id }, { $set: { token: { ...user.token!, expiresAt: '2000-01-01T00:00:00.000Z' } } });
    expect((await get(`/espace-membre/confirmer?jeton=${tokenFrom(sent[0])}`)).status).toBe(410);
    expect((await login('lea@exemple.test')).status).toBe(401);
  });

  it('envoie le lien du site à un membre et celui de l’administration à un administrateur', async () => {
    await post('/espace-membre/mot-de-passe', { email: 'zoe@exemple.test' });
    await expect.poll(() => sent.map((m) => m.to)).toEqual(['zoe@exemple.test']);
    await post('/espace-membre/mot-de-passe', { email: 'admin@test.ca' });
    await expect.poll(() => sent.length).toBe(2);
    expect(sent[1].text).toContain('/admin/reinitialiser#');
    const jeton = tokenFrom(sent[0]);
    expect((await post('/espace-membre/confirmer', { jeton, password: 'nouveau-mot-de-passe', again: 'nouveau-mot-de-passe' })).status).toBe(200);
    expect((await login('zoe@exemple.test')).status).toBe(401);
    expect((await login('zoe@exemple.test', 'nouveau-mot-de-passe')).status).toBe(303);
  });
});

describe('accès d’un membre', () => {
  it('refuse toute l’administration', async () => {
    const member = await t.addUser('membre');
    for (const url of ['/api/pages', '/api/settings', '/api/users', '/api/posts', '/api/editor/context']) expect((await member('GET', url)).status, url).toBe(403);
    expect((await member('GET', '/api/auth/me')).body.user.roles).toEqual(['membre']);
  });

  it('devient actif en passant à l’administration', async () => {
    const user = { _id: 'attente', name: 'Max', email: 'max@test.ca', roles: ['membre' as const], status: 'pending' as const, passwordHash: 'x', createdAt: '', lastLoginAt: null };
    await t.store.users.insertOne(user);
    expect((await t.admin('PUT', '/api/users/attente', { name: 'Max', email: 'max@test.ca', roles: ['lecture'] })).body.status).toBe('active');
  });

  it('ne suit pas un retour vers un autre site', async () => {
    for (const suite of ['https://exemple.com', '//exemple.com', '/\\exemple.com']) expect((await login('membre@test.ca', PASSWORD, suite)).location).toBe('/espace-membre');
    expect((await login('membre@test.ca', PASSWORD, '/secret')).location).toBe('/secret');
  });
});

describe('contenu réservé', () => {
  const at = (row: number) => ({ desktop: { col: 1, span: 12, row, rowSpan: 1 } });
  const text = (id: string, html: string, row: number, extra: object = {}) => ({ id, type: 'paragraph', props: { html: `<p>${html}</p>` }, layout: at(row), ...extra });
  const publish = async (title: string, content: object) => {
    const page = (await t.admin('POST', '/api/pages', { title })).body;
    const saved = (await t.admin('PUT', `/api/pages/${page._id}`, { version: page.version, slug: page.slug, draft: { title, ...content } })).body;
    const done = await t.admin('POST', `/api/pages/${page._id}/publish`, { version: saved.version });
    expect(done.status, JSON.stringify(done.body)).toBe(200);
    return page;
  };
  let formId = '';
  let member = '';

  beforeAll(async () => {
    formId = (await t.admin('POST', '/api/forms', { name: 'Membres', fields: [{ id: 'a', name: 'message', type: 'text', label: 'Message' }] })).body._id;
    const secret = await publish('Secret', { visibility: 'members', layout: { sections: [{ id: 's-a', blocks: [text('b-a', 'page-cachee', 1)] }] } });
    await publish('Mixte', {
      layout: {
        sections: [
          { id: 's-b', blocks: [text('b-b', 'visible-par-tous', 1), text('b-c', 'bloc-cache {{visiteur}}', 2, { visibility: 'members', css: 'color:#abcdef' })] },
          { id: 's-c', visibility: 'members', blocks: [text('b-d', 'section-cachee', 1), { id: 'b-e', type: 'form', props: { formId }, layout: at(2) }] },
        ],
      },
    });
    const menu = (await t.admin('POST', '/api/menus', { name: 'Principal', items: [{ id: 'm1', label: 'lien-reserve', pageId: secret._id }] })).body;
    await publish('Avec menu', { layout: { sections: [{ id: 's-d', blocks: [{ id: 'b-f', type: 'menu', props: { menuId: menu._id }, layout: at(1) }] }] } });
    member = (await login('membre@test.ca')).cookie;
  });

  it('n’envoie rien de réservé à un visiteur anonyme', async () => {
    const page = await get('/mixte');
    expect(page.body).toContain('visible-par-tous');
    for (const hidden of ['bloc-cache', 'section-cachee', '#abcdef', `/forms/${formId}`]) expect(page.body, hidden).not.toContain(hidden);
    const secret = await get('/secret');
    expect(secret.status).toBe(302);
    expect(secret.headers.location).toBe('/espace-membre/connexion?suite=%2Fsecret');
    expect(secret.body).not.toContain('page-cachee');
    expect((await get('/avec-menu')).body).not.toContain('lien-reserve');
    expect((await get('/sitemap.xml')).body).not.toContain('/secret');
  });

  it('montre tout à un membre, avec son nom', async () => {
    const page = await get('/mixte', member);
    for (const shown of ['visible-par-tous', 'bloc-cache membre', 'section-cachee', `/forms/${formId}`]) expect(page.body, shown).toContain(shown);
    expect(page.headers['cache-control']).toBe('private, no-cache');
    expect((await get('/secret', member)).body).toContain('page-cachee');
    expect((await get('/avec-menu', member)).body).toContain('lien-reserve');
  });

  it('protège aussi l’envoi d’un formulaire réservé', async () => {
    expect((await post(`/forms/${formId}`, { message: 'x' })).status).toBe(401);
    expect((await post(`/forms/${formId}`, { message: 'x' }, member)).status).toBe(303);
  });

  it('oublie la session à la déconnexion', async () => {
    expect((await post('/espace-membre/deconnexion', {}, member)).status).toBe(303);
    expect((await get('/secret', member)).status).toBe(302);
  });
});

describe('inscription sans courriel', () => {
  it('choisit le mot de passe tout de suite, attend l’approbation et ne touche pas un compte connu', async () => {
    const solo = await startApp();
    const send = async (url: string, fields: Record<string, string>, cookie = '') => {
      const res = await solo.app.inject({ method: 'POST', url, payload: new URLSearchParams(fields).toString(), headers: { 'content-type': 'application/x-www-form-urlencoded', ...(cookie ? { cookie } : {}) } });
      return { status: res.statusCode, body: res.body, cookie: String([res.headers['set-cookie']].flat()[0] ?? '').split(';')[0] };
    };
    const fields = { name: 'Noa', email: 'noa@exemple.test', password: PASSWORD, again: PASSWORD };
    await solo.admin('PUT', '/api/settings', { registration: true });
    expect((await send('/espace-membre/inscription', { ...fields, again: 'autre chose' })).status).toBe(400);
    expect((await send('/espace-membre/inscription', fields)).body).toContain('Demande enregistrée');
    const before = await solo.store.users.findOne({ email: 'admin@test.ca' });
    expect((await send('/espace-membre/inscription', { ...fields, email: 'admin@test.ca' })).body).toContain('Demande enregistrée');
    expect(await solo.store.users.findOne({ email: 'admin@test.ca' })).toEqual(before);

    expect((await send('/espace-membre/connexion', fields)).status).toBe(403);
    const user = (await solo.store.users.findOne({ email: fields.email }))!;
    await solo.admin('POST', `/api/users/${user._id}/approve`);
    const { cookie, status } = await send('/espace-membre/connexion', fields);
    expect(status).toBe(303);

    expect((await send('/espace-membre/profil', { name: 'Noa B.' }, cookie)).body).toContain('Profil enregistré');
    expect((await send('/espace-membre/profil', { name: 'Noa B.', phone: '450 555-1234 poste 12' }, cookie)).body).toContain('value="450 555-1234 poste 12"');
    expect((await send('/espace-membre/profil', { name: 'Noa B.', phone: 'pas un numéro' }, cookie)).body).toContain('Numéro de téléphone invalide');
    expect((await solo.store.users.findOne({ name: 'Noa B.' }))?.phone).toBe('450 555-1234 poste 12');
    const change = { current: PASSWORD, password: 'nouveau-mot-de-passe', again: 'nouveau-mot-de-passe' };
    expect((await send('/espace-membre/profil/mot-de-passe', { ...change, current: 'faux' }, cookie)).status).toBe(400);
    expect((await send('/espace-membre/profil/mot-de-passe', change, cookie)).body).toContain('Mot de passe changé');
    expect((await send('/espace-membre/connexion', { email: fields.email, password: 'nouveau-mot-de-passe' })).status).toBe(303);
    await solo.stop();
  });
});

describe('téléphone', () => {
  it('s’inscrit et se modifie dans l’administration', async () => {
    const created = await t.admin('POST', '/api/users', { name: 'Tél', email: 'tel@exemple.test', password: PASSWORD, roles: ['membre'], phone: ' +1 (450) 555-1234 ' });
    expect(created.body.phone).toBe('+1 (450) 555-1234');
    const url = `/api/users/${created.body._id}`;
    const base = { name: 'Tél', email: 'tel@exemple.test', roles: ['membre'] };
    // Champ absent : le numéro est conservé; vide : il est retiré.
    expect((await t.admin('PUT', url, base)).body.phone).toBe('+1 (450) 555-1234');
    expect((await t.admin('PUT', url, { ...base, phone: '123' })).status).toBe(400);
    expect((await t.admin('PUT', url, { ...base, phone: '' })).body.phone).toBeUndefined();
  });

  it('est facultatif à l’inscription sur le site', async () => {
    await openRegistration(true);
    expect((await post('/espace-membre/inscription', { name: 'Ana', email: 'ana@exemple.test', phone: '819 555-0000' })).status).toBe(200);
    await expect.poll(async () => (await t.store.users.findOne({ email: 'ana@exemple.test' }))?.phone).toBe('819 555-0000');
  });
});
