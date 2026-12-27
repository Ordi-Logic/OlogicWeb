import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApp, type TestApp } from './helpers';

let t: TestApp;
beforeAll(async () => { t = await startApp(); });
afterAll(async () => { await t.stop(); });

const newPage = async (title: string) => (await t.admin('POST', '/api/pages', { title })).body;
const publish = async (page: { _id: string; version: number }) => (await t.admin('POST', `/api/pages/${page._id}/publish`, { version: page.version })).body;
const rename = async (page: { _id: string; version: number; draft: object }, slug: string) => {
  const r = await t.admin('PUT', `/api/pages/${page._id}`, { version: page.version, slug, draft: page.draft });
  expect(r.status).toBe(200);
  return r.body;
};
const list = async () => (await t.admin('GET', '/api/redirects')).body as { redirects: { from: string; to: string | null; auto: boolean }[]; missing: { path: string; count: number }[] };
const goes = async (url: string, to: string) => {
  const r = await t.anon('GET', url);
  expect([r.status, r.headers.location]).toEqual([301, to]);
};

describe('redirections automatiques', () => {
  it('suit une page publiée d’un renommage à l’autre, sans chaîne', async () => {
    let page = await publish(await newPage('Atelier'));
    page = await rename(page, 'ateliers');
    await goes('/atelier', '/ateliers');
    await goes('/atelier/?a=1&b=%C3%A9', '/ateliers?a=1&b=%C3%A9');
    page = await rename(page, 'cours');
    await goes('/atelier', '/cours');
    await goes('/ateliers', '/cours');

    // Revenue à sa première adresse, la page n'est plus redirigée depuis elle.
    page = await rename(page, 'atelier');
    expect((await t.anon('GET', '/atelier')).status).toBe(200);
    await goes('/cours', '/atelier');
    expect((await list()).redirects.map((r) => r.from).sort()).toEqual(['/ateliers', '/cours']);

    await t.admin('POST', `/api/pages/${page._id}/unpublish`, { version: page.version });
    expect((await t.anon('GET', '/cours')).status).toBe(404);
  });

  it('ignore un brouillon', async () => {
    const page = await newPage('Brouillon');
    await rename(page, 'autre-brouillon');
    expect((await t.anon('GET', '/brouillon')).status).toBe(404);
  });

  it('suit les articles et les catégories publiés', async () => {
    const post = (await t.admin('POST', '/api/posts', { title: 'Billet', slug: 'billet', status: 'published' })).body;
    expect((await t.admin('PUT', `/api/posts/${post._id}`, { ...post, slug: 'nouveau-billet' })).status).toBe(200);
    await goes('/articles/billet', '/articles/nouveau-billet');

    const category = (await t.admin('POST', '/api/categories', { name: 'Avis' })).body;
    expect((await t.admin('PUT', `/api/categories/${category._id}`, { ...category, slug: 'annonces' })).status).toBe(200);
    await goes('/categories/avis', '/categories/annonces');
  });

  it('n’enregistre rien quand la modification est refusée', async () => {
    await t.admin('POST', '/api/posts', { title: 'Pris', slug: 'pris', status: 'published' });
    const post = (await t.admin('POST', '/api/posts', { title: 'Libre', slug: 'libre', status: 'published' })).body;
    expect((await t.admin('PUT', `/api/posts/${post._id}`, { ...post, slug: 'pris' })).status).toBe(409);
    expect((await list()).redirects.map((r) => r.from)).not.toContain('/articles/libre');
  });

  it('garde la langue de l’adresse', async () => {
    expect((await t.admin('PUT', '/api/settings', { bilingual: true })).status).toBe(200);
    const page = await publish(await newPage('Équipe'));
    const copy = (await t.admin('POST', `/api/translate/pages/${page._id}`)).body;
    await rename(await publish(copy), 'team');
    await goes('/en/equipe', '/en/team');
    expect((await t.anon('GET', '/equipe')).status).toBe(200);
    const category = (await t.admin('POST', '/api/categories', { name: 'Jeux' })).body;
    await t.admin('PUT', `/api/categories/${category._id}`, { ...category, slug: 'loisirs' });
    await goes('/en/categories/jeux', '/en/categories/loisirs');
    await t.admin('POST', '/api/redirects', { from: '/en/old', to: '/contact' });
    await goes('/en/old', '/contact');
    await t.admin('PUT', '/api/settings', { bilingual: false });
  });
});

describe('redirections saisies et adresses introuvables', () => {
  it('compte les adresses introuvables, puis les retire une fois redirigées', async () => {
    for (let i = 0; i < 2; i++) expect((await t.anon('GET', '/ancien/contact%20nous.php?x=1')).status).toBe(404);
    await t.anon('GET', '/.env');
    await t.anon('GET', '/wp-login.php');
    const { missing } = await list();
    expect(missing.find((m) => m.path === '/ancien/contact nous.php')).toMatchObject({ count: 2 });
    expect(missing.map((m) => m.path)).not.toContain('/.env');
    expect(missing.map((m) => m.path)).not.toContain('/wp-login.php');

    expect((await t.admin('POST', '/api/redirects', { from: '/ancien/contact%20nous.php', to: 'https://exemple.com/é' })).status).toBe(200);
    await goes('/ancien/contact%20nous.php', 'https://exemple.com/%C3%A9');
    expect((await list()).missing.map((m) => m.path)).not.toContain('/ancien/contact nous.php');

    expect((await t.admin('DELETE', `/api/redirects?from=${encodeURIComponent('/ancien/contact nous.php')}`)).status).toBe(200);
    expect((await t.anon('GET', '/ancien/contact%20nous.php')).status).toBe(404);
    await t.admin('DELETE', '/api/missing');
    expect((await list()).missing).toEqual([]);
  });

  it('refuse les adresses réservées, les destinations douteuses et les boucles', async () => {
    for (const body of [{ from: '/admin/x', to: '/a' }, { from: '/en/api/x', to: '/a' }, { from: '/', to: '/a' }, { from: 'a', to: '/a' }, { from: '/a', to: '//exemple.com' }, { from: '/a', to: 'javascript:alert(1)' }, { from: '/a', to: '/a?x=1' }])
      expect((await t.admin('POST', '/api/redirects', body)).status, JSON.stringify(body)).toBe(400);
    expect((await t.admin('POST', '/api/redirects', { from: '/un', to: '/deux' })).status).toBe(200);
    expect((await t.admin('POST', '/api/redirects', { from: '/deux', to: '/un' })).status).toBe(400);
  });

  it('réserve les changements aux administrateurs', async () => {
    const editor = await t.addUser('ecriture');
    expect((await editor('GET', '/api/redirects')).status).toBe(200);
    expect((await editor('POST', '/api/redirects', { from: '/x', to: '/y' })).status).toBe(403);
    expect((await editor('DELETE', '/api/missing')).status).toBe(403);
    expect((await t.anon('GET', '/api/redirects')).status).toBe(401);
  });
});
