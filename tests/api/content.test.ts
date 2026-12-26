import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApp, type TestApp } from './helpers';

let t: TestApp;
let api: Server;
let apiUrl = '';
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
beforeAll(async () => {
  api = createServer((req, res) => res.end(JSON.stringify({ items: [{ nom: '<b>Un</b>', lien: 'javascript:x', secret: 'non-associe' }], recu: req.headers.authorization })));
  await new Promise<void>((r) => api.listen(0, '127.0.0.1', r));
  apiUrl = `http://127.0.0.1:${(api.address() as AddressInfo).port}/`;
  t = await startApp({ API_ALLOW_PRIVATE_HOSTS: '127.0.0.1' });
});
afterAll(async () => {
  await t.stop();
  api.close();
});

const at = { desktop: { col: 1, span: 12, row: 1, rowSpan: 1 } };
const newPage = async (title: string) => (await t.admin('POST', '/api/pages', { title })).body;
const save = (page: { _id: string; slug: string; version: number; draft: object }, blocks: object[]) =>
  t.admin('PUT', `/api/pages/${page._id}`, { version: page.version, slug: page.slug, draft: { ...page.draft, layout: { sections: [{ id: 's1', blocks }] } } });

describe('site de départ', () => {
  it('sert toutes les pages publiées, avec en-tête et pied de page', async () => {
    for (const url of ['/', '/services', '/blog', '/contact', '/articles/bienvenue']) {
      const res = await t.anon('GET', url);
      expect(res.status, url).toBe(200);
      expect(res.body).toContain('ol-site-header');
      expect(res.body).toContain('© ');
      expect(res.body).not.toContain('CSS ignoré');
    }
    expect((await t.anon('GET', '/rien')).status).toBe(404);
    expect((await t.anon('GET', '/sitemap.xml')).body).toContain('/services');
  });
  it('crée une page depuis chaque modèle', async () => {
    const templates = (await t.admin('GET', '/api/templates/builtin')).body;
    expect(templates).toHaveLength(8);
    for (const m of templates) {
      const { status, body } = await t.admin('POST', '/api/pages', { title: `Essai ${m.name}`, templateId: m._id });
      expect(status, m.name).toBe(200);
      expect((await t.admin('GET', `/api/pages/${body._id}/preview`)).status).toBe(200);
    }
  });
});

describe('pages', () => {
  it('brouillon, publication, révision, restauration', async () => {
    const page = await newPage('Ma page');
    expect(page.slug).toBe('ma-page');
    const v2 = (await save(page, [{ id: 'b1', type: 'title', props: { text: 'Version A' }, layout: at }])).body;
    expect((await t.anon('GET', '/ma-page')).status).toBe(404);
    const v3 = (await t.admin('POST', `/api/pages/${page._id}/publish`, { version: v2.version })).body;
    expect((await t.anon('GET', '/ma-page')).body).toContain('Version A');
    const v4 = (await save(v3, [{ id: 'b1', type: 'title', props: { text: 'Version B' }, layout: at }])).body;
    expect((await t.anon('GET', '/ma-page')).body).not.toContain('Version B');
    expect((await t.admin('GET', `/api/pages/${page._id}/preview`)).body).toContain('Version B');
    const [rev] = (await t.admin('GET', `/api/pages/${page._id}/revisions`)).body;
    const back = (await t.admin('POST', `/api/pages/${page._id}/restore/${rev._id}`, { version: v4.version })).body;
    expect(JSON.stringify(back.draft)).toContain('Version A');
  });
  it('signale une modification concurrente', async () => {
    const page = await newPage('Concurrence');
    const results = await Promise.all([save(page, []), save(page, [])]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
  });
  it('nettoie et valide les blocs', async () => {
    const page = await newPage('Sécurité');
    const ok = await save(page, [{ id: 'b1', type: 'paragraph', props: { html: '<p>a<img src=x onerror=alert(1)><script>x</script></p>' }, layout: at }]);
    expect(ok.body.draft.layout.sections[0].blocks[0].props.html).not.toMatch(/onerror|script/);
    expect((await save(ok.body, [{ id: 'b1', type: 'inconnu', layout: at }])).status).toBe(400);
    expect((await save(ok.body, [{ id: 'b1', type: 'title', props: { href: 'javascript:x' }, layout: at }])).status).toBe(400);
  });
  it('protège l’accueil, l’en-tête et les adresses réservées', async () => {
    expect((await t.admin('DELETE', '/api/pages/page-accueil')).status).toBe(409);
    expect((await t.admin('DELETE', '/api/pages/zone-entete')).status).toBe(409);
    expect((await t.admin('POST', '/api/pages', { title: 'x', slug: 'admin' })).status).toBe(400);
    expect((await t.admin('POST', '/api/pages', { title: 'Admin' })).body.slug).toBe('page-admin');
  });
});

describe('formulaires', () => {
  const post = (payload: Record<string, string>, accept = 'text/html') => t.app.inject({ method: 'POST', url: '/forms/form-contact', headers: { accept, 'content-type': 'application/x-www-form-urlencoded' }, payload: new URLSearchParams(payload).toString() });
  it('enregistre, valide et piège les robots', async () => {
    const good = { nom: '=1+1', courriel: 'a@b.ca', message: 'Allo', _page: '/contact' };
    const res = await post(good);
    expect([res.statusCode, res.headers.location]).toEqual([303, '/contact?envoye=form-contact#form-form-contact']);
    expect((await post({ ...good, courriel: 'x' }, 'application/json')).json().fields.courriel).toBeTruthy();
    expect((await post({ ...good, _site_web: 'spam' })).statusCode).toBe(303);
    expect((await post({ ...good, _page: '//evil.com' })).headers.location).toMatch(/^\/\?/);
    const { body } = await t.admin('GET', '/api/forms/form-contact/submissions');
    expect(body.total).toBe(2);
    expect((await t.admin('GET', '/api/forms/form-contact/submissions.csv')).body).toContain(`"'=1+1"`);
  });
});

describe('données', () => {
  it('affiche une collection personnalisée, sans les brouillons', async () => {
    const type = (await t.admin('POST', '/api/contentTypes', { name: 'Produits', fields: [{ key: 'nom', label: 'Nom', type: 'text', required: true }, { key: 'prix', label: 'Prix', type: 'number' }, { key: 'desc', label: 'Description', type: 'richtext' }] })).body;
    const add = (values: object, status = 'published') => t.admin('POST', '/api/entries', { typeId: type._id, values, status });
    expect((await add({ prix: 3 })).status).toBe(400);
    await add({ nom: 'Pomme', prix: 10, desc: '<p>Rouge<script>x</script></p>' });
    await add({ nom: 'Poire', prix: 9 });
    await add({ nom: 'Cachée', prix: 1 }, 'draft');
    const binding = { kind: 'collection', sourceId: type._id, sort: { field: 'prix', dir: 'asc' }, filters: [{ field: 'prix', op: 'gt', value: '2' }], map: { title: 'nom', text: 'desc' } };
    const { data } = (await t.admin('POST', '/api/editor/data', { blocks: [{ id: 'b1', type: 'datalist', binding }] })).body;
    expect(data.b1).toEqual([{ title: 'Poire', text: '' }, { title: 'Pomme', text: '<p>Rouge</p>' }]);
    const page = await newPage('Produits');
    const saved = (await save(page, [{ id: 'b1', type: 'datalist', binding, layout: at }])).body;
    await t.admin('POST', `/api/pages/${page._id}/publish`, { version: saved.version });
    const html = (await t.anon('GET', '/produits')).body;
    expect(html).toContain('Pomme');
    expect(html).not.toContain('Cachée');
  });
  it('associe une API externe sans fuite ni HTML actif', async () => {
    const source = (await t.admin('POST', '/api/dataSources', { name: 'API', url: apiUrl, itemsPath: 'items', headers: [{ name: 'Authorization', value: 'JETON' }] })).body;
    expect(JSON.stringify(source)).not.toContain('JETON');
    await t.admin('PUT', `/api/dataSources/${source._id}`, { ...source, name: 'Renommée' });
    expect((await t.store.dataSources.findOne({ _id: source._id }))!.headers[0].value).toBe('JETON');
    expect(JSON.stringify((await t.admin('GET', '/api/db/dataSources')).body)).not.toContain('JETON');
    const binding = { kind: 'api', sourceId: source._id, map: { title: 'nom', text: 'nom', link: 'lien' } };
    const { data } = (await t.admin('POST', '/api/editor/data', { blocks: [{ id: 'b1', type: 'datalist', binding }] })).body;
    expect(data.b1).toEqual([{ title: '<b>Un</b>', text: '<p>&lt;b&gt;Un&lt;/b&gt;</p>', link: '' }]);
  });
  it('navigateur : valide, masque et refuse les opérations dangereuses', async () => {
    expect((await t.admin('GET', '/api/db/sessions')).status).toBe(404);
    expect((await t.admin('GET', `/api/db/pages?filter=${encodeURIComponent('{"$where":"1"}')}`)).status).toBe(400);
    expect((await t.admin('GET', `/api/db/users?filter=${encodeURIComponent('{"$or":[{"passwordHash":{"$gt":"a"}}]}')}`)).status).toBe(400);
    expect((await t.admin('POST', '/api/db/users', { doc: '{}' })).status).toBe(403);
    expect((await t.admin('POST', '/api/db/menus', { doc: '{"_id":"m1"}' })).status).toBe(400);
    expect((await t.admin('DELETE', `/api/db/pages?id=${encodeURIComponent('"page-accueil"')}`)).status).toBe(409);
    expect((await t.admin('POST', '/api/db/notes', { doc: '{"texte":"libre"}' })).status).toBe(200);
    const { docs } = (await t.admin('GET', '/api/db/notes')).body;
    const id = encodeURIComponent(JSON.stringify(docs[0]._id));
    expect((await t.admin('PUT', `/api/db/notes?id=${id}`, { doc: '{"texte":"modifié"}' })).status).toBe(200);
    expect((await t.admin('GET', '/api/db/notes')).body.docs[0].texte).toBe('modifié');
    expect((await t.admin('DELETE', `/api/db/notes?id=${id}`)).status).toBe(200);
  });
});

describe('médias', () => {
  const upload = (name: string, content: Buffer, type: string) => {
    const body = Buffer.concat([Buffer.from(`--X\r\nContent-Disposition: form-data; name="file"; filename="${name}"\r\nContent-Type: ${type}\r\n\r\n`), content, Buffer.from('\r\n--X--\r\n')]);
    return t.admin.call(null, 'GET', '/api/auth/me').then(() => t.app.inject({ method: 'POST', url: '/api/media', headers: { 'content-type': 'multipart/form-data; boundary=X', cookie }, payload: body }));
  };
  let cookie = '';
  it('accepte une image et refuse un SVG déguisé', async () => {
    const login = await t.app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: 'admin@test.ca', password: 'motdepasse-test' } });
    cookie = String([login.headers['set-cookie']].flat()[0]).split(';')[0];
    const ok = await upload('été (1).png', PNG, 'image/png');
    expect(ok.statusCode, ok.body).toBe(200);
    const [item] = ok.json();
    const got = await t.app.inject({ url: item.url });
    expect(got.rawPayload.equals(PNG)).toBe(true);
    expect(got.headers['content-type']).toBe('image/png');
    expect((await upload('x.png', Buffer.from('<svg onload=alert(1)>'), 'image/png')).statusCode).toBe(400);
  });
});

describe('blocs à éléments', () => {
  it('nettoie le HTML de chaque réponse de FAQ et autorise les seuls lecteurs vidéo connus', async () => {
    const page = await newPage('Questions');
    const res = await save(page, [{ id: 'faq', type: 'accordion', layout: at, props: { items: [{ question: 'A ?', answer: '<p onclick="x()">Oui</p><script>x()</script>' }] } }]);
    expect(res.status).toBe(200);
    expect(res.body.draft.layout.sections[0].blocks[0].props.items[0].answer).toBe('<p>Oui</p>');
    const home = await t.anon('GET', '/');
    expect(home.headers['content-security-policy']).toContain("frame-src 'self' https://www.youtube-nocookie.com https://player.vimeo.com https://www.openstreetmap.org;");
  });
});
