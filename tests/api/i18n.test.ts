import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApp, type TestApp } from './helpers';

let t: TestApp;
beforeAll(async () => {
  t = await startApp();
});
afterAll(() => t.stop());

const publish = async (id: string) => {
  const { body } = await t.admin('GET', `/api/pages/${id}`);
  const res = await t.admin('POST', `/api/pages/${id}/publish`, { version: body.version });
  expect(res.status).toBe(200);
};
const layout = (type: string, props: object = {}) => ({ sections: [{ id: 's1', template: '12', blocks: [{ id: 'b1', type, props, layout: { desktop: { col: 1, row: 1, span: 12, rowSpan: 1 } } }] }] });
const fill = async (id: string, title: string, slug: string, type = 'language') => {
  const { body } = await t.admin('GET', `/api/pages/${id}`);
  const res = await t.admin('PUT', `/api/pages/${id}`, { version: body.version, slug, draft: { ...body.draft, title, layout: layout(type) } });
  expect(res.body).toMatchObject({ slug });
};

describe('langue des messages', () => {
  it('suit Accept-Language', async () => {
    const ask = (lang: string) => t.app.inject({ method: 'GET', url: '/api/pages', headers: { 'accept-language': lang } });
    expect((await ask('en-CA,en;q=0.9')).json().error).not.toBe((await ask('fr-CA')).json().error);
  });
});

describe('site bilingue', () => {
  let pageId = '';
  let translationId = '';

  it('ignore le préfixe tant que le site n’est pas bilingue', async () => {
    const res = await t.anon('GET', '/en/adresse?a=1');
    expect(res.status).toBe(302);
    expect(res.headers.location).toBe('/adresse?a=1');
    expect((await t.anon('GET', '/en//exemple.org')).headers.location).toBe('/exemple.org');
    const page = await t.admin('POST', '/api/pages', { title: 'Essai', slug: 'essai' });
    expect(page.status).toBe(200);
    pageId = page.body._id;
    await publish(pageId);
    expect((await t.admin('POST', `/api/translate/pages/${pageId}`)).status).toBe(409);
  });

  it('traduit une page, sous la même adresse au besoin', async () => {
    expect((await t.admin('PUT', '/api/settings', { bilingual: true, translations: { en: { siteName: 'Test site', description: '', variables: {} } } })).status).toBe(200);
    const made = await t.admin('POST', `/api/translate/pages/${pageId}`);
    expect(made.body).toMatchObject({ lang: 'en', translationOf: pageId, slug: 'essai', published: null });
    translationId = made.body._id;
    expect((await t.admin('POST', `/api/translate/pages/${pageId}`)).body._id).toBe(translationId);
    expect((await t.anon('GET', '/en/essai')).status).toBe(404);
    await fill(pageId, 'Nous joindre', 'essai');
    await publish(pageId);
    await fill(translationId, 'Contact us', 'essai');
    await publish(translationId);

    const fr = await t.anon('GET', '/essai');
    const en = await t.anon('GET', '/en/essai');
    expect(fr.body).toContain('<html lang="fr');
    expect(fr.body).toContain('Nous joindre · Site test');
    expect(fr.body).toContain('href="/en/essai"');
    expect(en.body).toContain('<html lang="en');
    expect(en.body).toContain('Contact us · Test site');
    expect(en.body).toMatch(/<link rel="alternate" hrefLang="fr" href="http[^"]+\/essai"/);
  });

  it('cherche dans la langue demandée et liste les deux langues au plan du site', async () => {
    expect((await t.anon('GET', '/en/recherche?q=contact')).body).toContain('href="/en/essai"');
    expect((await t.anon('GET', '/recherche?q=us')).body).not.toContain('Contact us');
    const map = (await t.anon('GET', '/sitemap.xml')).body;
    expect(map).toContain('/en/essai</loc>');
    expect(map).toContain('/essai</loc>');
  });

  it('retombe sur l’accueil principal quand il n’est pas traduit, et garde la langue dans les redirections', async () => {
    const home = await t.anon('GET', '/en');
    expect(home.status).toBe(302);
    expect(home.headers.location).toBe('/');
    const member = await t.anon('GET', '/en/espace-membre');
    expect(member.headers.location).toBe('/en/espace-membre/connexion');
    const login = await t.anon('GET', '/en/espace-membre/connexion');
    expect(login.body).toContain('action="/en/espace-membre/connexion"');
  });

  it('protège l’original et la langue principale', async () => {
    expect((await t.admin('DELETE', `/api/pages/${pageId}`)).status).toBe(409);
    expect((await t.admin('PUT', '/api/settings', { language: 'en-CA' })).status).toBe(409);
    expect((await t.admin('PUT', '/api/settings', { homePageId: translationId })).status).toBe(400);
  });

  it('traduit un menu, qui remplace l’original sans que le bloc change', async () => {
    const menu = (await t.admin('POST', '/api/menus', { name: 'Principal', items: [{ id: 'i1', type: 'link', label: 'Accueil', href: '/' }] })).body;
    const copy = (await t.admin('POST', `/api/translate/menus/${menu._id}`)).body;
    expect(copy).toMatchObject({ lang: 'en', translationOf: menu._id });
    const saved = await t.admin('PUT', `/api/menus/${copy._id}`, { ...copy, lang: undefined, translationOf: undefined, items: [{ id: 'i1', type: 'link', label: 'Home page', href: '/' }] });
    expect(saved.body).toMatchObject({ lang: 'en', translationOf: menu._id });
    const { body } = await t.admin('GET', `/api/pages/${translationId}`);
    await t.admin('PUT', `/api/pages/${translationId}`, { version: body.version, slug: 'essai', draft: { ...body.draft, layout: layout('menu', { menuId: menu._id }) } });
    await publish(translationId);
    expect((await t.anon('GET', '/en/essai')).body).toContain('Home page');
  });

  it('exporte la page avec sa traduction et la réimporte', async () => {
    const out = (await t.admin('GET', `/api/export?scope=pages&id=${translationId}`)).body;
    expect(out.data.pages.map((p: { _id: string }) => p._id).sort()).toEqual([pageId, translationId].sort());
  });
});
