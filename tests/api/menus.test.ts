import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { slugify } from '@ologic/shared';
import { upgradeData } from '../../apps/server/src/upgrade';
import { startApp, type TestApp } from './helpers';

let t: TestApp;
beforeAll(async () => {
  t = await startApp();
});
afterAll(() => t.stop());

const get = async (url: string, cookie = '') => (await t.app.inject({ method: 'GET', url, headers: cookie ? { cookie } : {} }));
const at = (row: number) => ({ desktop: { col: 1, span: 12, row, rowSpan: 1 } });
const category = async (body: object) => (await t.admin('POST', '/api/categories', body)).body;
const article = async (title: string, categories: string[]) =>
  (await t.admin('POST', '/api/posts', { title, slug: slugify(title), categories, status: 'published' })).body;
async function publish(title: string, blocks: object[]) {
  const page = (await t.admin('POST', '/api/pages', { title })).body;
  const saved = (await t.admin('PUT', `/api/pages/${page._id}`, { version: page.version, slug: page.slug, draft: { title, layout: { sections: [{ id: 's-1', blocks }] } } })).body;
  expect((await t.admin('POST', `/api/pages/${page._id}/publish`, { version: saved.version })).status).toBe(200);
  return page;
}

describe('catégories', () => {
  it('compose l’adresse, la garde unique et limite à deux niveaux', async () => {
    const a = await category({ name: 'Événements' });
    expect(a).toMatchObject({ slug: 'evenements', parentId: '' });
    expect((await t.admin('POST', '/api/categories', { name: 'Evenements' })).status).toBe(409);
    const b = await category({ name: 'Ateliers', parentId: a._id });
    expect((await t.admin('POST', '/api/categories', { name: 'Trop profond', parentId: b._id })).status).toBe(400);
    expect((await t.admin('PUT', `/api/categories/${a._id}`, { ...a, parentId: b._id })).status).toBe(400);
    expect((await t.admin('POST', '/api/categories', { name: 'Perdue', parentId: 'inconnue' })).status).toBe(400);
  });

  it('classe un article dans plusieurs catégories, et les montre avec leurs sous-catégories', async () => {
    const parent = await category({ name: 'Recettes' });
    const child = await category({ name: 'Desserts', parentId: parent._id });
    const other = await category({ name: 'Famille' });
    await article('Tarte aux pommes', [child._id, other._id]);

    for (const slug of ['recettes', 'desserts', 'famille']) expect((await get(`/categories/${slug}`)).body, slug).toContain('Tarte aux pommes');
    expect((await get('/categories/evenements')).body).not.toContain('Tarte aux pommes');
    expect((await get('/categories/inconnue')).statusCode).toBe(404);
    const post = (await get('/articles/tarte-aux-pommes')).body;
    expect(post).toContain('href="/categories/desserts"');
    expect(post).toContain('href="/categories/famille"');
    const sitemap = (await get('/sitemap.xml')).body;
    expect(sitemap).toContain('/categories/recettes<');
    expect(sitemap).not.toContain('/categories/evenements<');
  });

  it('retire la catégorie supprimée des articles et remonte ses sous-catégories', async () => {
    const parent = await category({ name: 'Passagère' });
    const child = await category({ name: 'Orpheline', parentId: parent._id });
    const post = await article('Éphémère', [parent._id, child._id]);
    expect((await t.admin('DELETE', `/api/categories/${parent._id}`)).status).toBe(200);
    expect((await t.admin('GET', `/api/posts/${post._id}`)).body.categories).toEqual([child._id]);
    expect((await t.admin('GET', `/api/categories/${child._id}`)).body.parentId).toBe('');
  });

  it('convertit l’ancienne catégorie en texte', async () => {
    const post = await article('Ancien', []);
    const old = (await t.store.posts.findOne({ _id: post._id }))!;
    await t.store.posts.replaceOne({ _id: post._id }, { ...old, categories: undefined, category: 'recettes' } as never);
    await upgradeData(t.store);
    const after = (await t.store.posts.findOne({ _id: post._id }))!;
    const recettes = (await t.store.categories.findOne({ slug: 'recettes' }))!;
    expect(after.categories).toEqual([recettes._id]);
    expect('category' in after).toBe(false);
  });

  it('exporte les catégories avec les articles', async () => {
    const out = (await t.admin('GET', '/api/export?scope=posts')).body;
    const names = out.data.categories.map((c: { name: string }) => c.name);
    expect(names).toEqual(expect.arrayContaining(['Recettes', 'Desserts', 'Famille']));
  });
});

describe('menus', () => {
  let menuId = '';
  beforeAll(async () => {
    const recettes = (await t.store.categories.findOne({ slug: 'recettes' }))!;
    const menu = (await t.admin('POST', '/api/menus', {
      name: 'Principal',
      items: [
        { id: 'a', label: 'Cuisine', categoryId: recettes._id, articles: 5, display: 'panel' },
        { id: 'b', label: 'Services', href: '/services', children: [{ id: 'b1', label: 'Conseil', children: [{ id: 'b2', label: 'Audit', href: '/audit' }] }] },
        { id: 'c', label: 'Se connecter', href: '/espace-membre/connexion', visibility: 'guests' },
        { id: 'd', label: 'Mon dossier', href: '/dossier', visibility: 'members' },
        { id: 'e', label: 'Parent', href: '/p', children: [{ id: 'e1', label: 'Secret imbriqué', href: '/s', visibility: 'members' }] },
      ],
    })).body;
    menuId = menu._id;
    await publish('Navigation', [{ id: 'b-m', type: 'menu', props: { menuId }, layout: at(1) }]);
  });

  it('rend les sous-menus, le panneau et les articles de la catégorie', async () => {
    const body = (await get('/navigation')).body;
    expect(body).toContain('class="has-children ol-panel"');
    expect(body).toContain('href="/categories/recettes"');
    expect(body).toContain('href="/categories/desserts"');
    expect(body).toContain('href="/articles/tarte-aux-pommes"');
    expect(body).toContain('href="/audit"');
    expect(body).toContain('aria-label="Sous-menu Services"');
  });

  it('adapte les éléments à la personne, sans envoyer ceux qui ne la concernent pas', async () => {
    const anon = (await get('/navigation')).body;
    expect(anon).toContain('Se connecter');
    expect(anon).not.toContain('Mon dossier');
    expect(anon).not.toContain('Secret imbriqué');
    await t.addUser('membre');
    const res = await t.app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: 'membre@test.ca', password: 'motdepasse-test' } });
    const member = (await get('/navigation', String(res.headers['set-cookie']).split(';')[0])).body;
    expect(member).toContain('Mon dossier');
    expect(member).toContain('Secret imbriqué');
    expect(member).not.toContain('>Se connecter<');
  });

  it('relit un menu enregistré avant les nouveaux réglages', async () => {
    await t.store.menus.insertOne({ _id: 'vieux', name: 'Vieux', items: [{ id: 'z', label: 'Ancien lien', pageId: '', href: '/x', children: [{ id: 'z1', label: 'Sous', pageId: '', href: '/y' }] }] } as never);
    await publish('Vieux menu', [{ id: 'b-v', type: 'menu', props: { menuId: 'vieux' }, layout: at(1) }]);
    expect((await get('/vieux-menu')).body).toContain('href="/y"');
    expect((await t.admin('GET', '/api/menus/vieux')).body.items[0].display).toBe('dropdown');
  });
});

describe('panneau, compte et variables des articles', () => {
  it('décrit les sous-catégories dans le panneau et propose le compte', async () => {
    const top = (await t.admin('POST', '/api/categories', { name: 'Cloud' })).body;
    await t.admin('POST', '/api/categories', { name: 'Calcul', parentId: top._id, description: 'Instances dédiées' });
    const menu = (await t.admin('POST', '/api/menus', { name: 'Panneau', items: [{ id: 'p', label: 'Produits', display: 'panel', description: 'Titre du panneau', children: [{ id: 'p1', label: 'Infrastructure', categoryId: top._id, subcategories: true }] }] })).body;
    await publish('Produits', [{ id: 'b-p', type: 'menu', props: { menuId: menu._id, showAccount: true }, layout: at(1) }]);
    const body = (await get('/produits')).body;
    expect(body).toContain('<li class="ol-panel-head">Titre du panneau</li>');
    expect(body).toContain('href="/categories/calcul"');
    expect(body).toContain('<p class="ol-menu-desc">Instances dédiées</p>');
    expect(body).toContain('class="ol-account"');
    expect(body).toContain('href="/espace-membre/connexion?suite=%2Fproduits"');
  });

  it('remplace les variables d’un article', async () => {
    await t.admin('POST', '/api/posts', { title: 'Bilan {{site}}', slug: 'bilan', excerpt: 'Sur {{page}}', html: '<p>Ici {{site}}</p>', status: 'published' });
    const body = (await get('/articles/bilan')).body;
    expect(body).toContain('<h1>Bilan Site test</h1>');
    expect(body).toContain('Ici Site test');
    expect(body).toContain('content="Sur Bilan Site test"');
  });
});

describe('bloc Connexion', () => {
  it('propose le formulaire aux visiteurs et le compte aux personnes connectées', async () => {
    await publish('Entrer', [{ id: 'b-l', type: 'login', props: {}, layout: at(1) }]);
    const anon = (await get('/entrer')).body;
    expect(anon).toContain('action="/espace-membre/connexion"');
    expect(anon).toContain('name="suite" value="/entrer"');
    expect(anon).not.toContain('Créer un compte');
    const res = await t.app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: 'admin@test.ca', password: 'motdepasse-test' } });
    const connected = (await get('/entrer', String(res.headers['set-cookie']).split(';')[0])).body;
    expect(connected).toContain('Bonjour Ada');
    expect(connected).toContain('action="/espace-membre/deconnexion"');
    expect(connected).not.toContain('name="password"');
  });
});

describe('présentations des sous-menus', () => {
  it('enregistre la présentation et l’image, et complète un menu ancien', async () => {
    const menu = (await t.admin('POST', '/api/menus', { name: 'Vitrine' })).body;
    const items = [{ id: 'a', label: 'A', display: 'cards', children: [{ id: 'b', label: 'B', href: '/b', image: '/assets/b.jpg' }] }];
    const saved = await t.admin('PUT', `/api/menus/${menu._id}`, { ...menu, items });
    expect(saved.status).toBe(200);
    expect(saved.body.items[0]).toMatchObject({ display: 'cards', image: '', children: [{ image: '/assets/b.jpg' }] });
    expect((await t.admin('PUT', `/api/menus/${menu._id}`, { ...saved.body, items: [{ ...items[0], display: 'inconnue' }] })).status).toBe(400);
  });
});
