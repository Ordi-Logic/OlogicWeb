import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApp, type TestApp } from './helpers';

let t: TestApp;
beforeAll(async () => {
  t = await startApp();
  const settings = (await t.admin('GET', '/api/settings')).body;
  await t.admin('PUT', '/api/settings', { ...settings, bilingual: true });
});
afterAll(async () => { await t.stop(); });

const post = async (slug: string, extra: object = {}) => (await t.admin('POST', '/api/posts', { title: slug, slug, status: 'published', ...extra })).body;
const feed = async (url = '/rss.xml') => String((await t.anon('GET', url)).body);
const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

describe('flux RSS', () => {
  it('ne donne que les articles en ligne', async () => {
    await post('visible', { excerpt: 'Des nouvelles de {{site}}' });
    await post('brouillon', { status: 'draft' });
    await post('programme', { startDate: day(3) });
    await post('expire', { endDate: day(-3) });
    const res = await t.anon('GET', '/rss.xml');
    expect(res.headers['content-type']).toBe('application/rss+xml; charset=utf-8');
    expect(res.body).toContain('/articles/visible</link>');
    expect(res.body).toContain('<description>Des nouvelles de Site test</description>');
    expect(res.body).not.toMatch(/brouillon|programme|expire/);
  });

  it('échappe le XML et n’envoie pas le texte des blocs', async () => {
    const block = { id: 'p', type: 'paragraph', props: { html: '<p>Texte complet</p>' }, visibility: 'members', layout: { desktop: { col: 1, row: 1, span: 12, rowSpan: 1 } } };
    await post('speciaux', { title: 'A & <B>', layout: { sections: [{ id: 's', blocks: [block] }] } });
    const body = await feed();
    expect(body).toContain('<title>A &amp; &lt;B&gt;</title>');
    expect(body).not.toContain('Texte complet');
  });

  it('donne une catégorie avec ses sous-catégories', async () => {
    const parent = (await t.admin('POST', '/api/categories', { name: 'Village', slug: 'village' })).body;
    const child = (await t.admin('POST', '/api/categories', { name: 'Locales', slug: 'locales', parentId: parent._id })).body;
    await post('du-village', { categories: [child._id] });
    const body = await feed('/categories/village/rss.xml');
    expect(body).toContain('<title>Village · Site test</title>');
    expect(body).toContain('/articles/du-village');
    expect(body).not.toContain('/articles/visible');
    expect((await t.anon('GET', '/categories/inconnue/rss.xml')).status).toBe(404);
  });

  it('sépare les langues', async () => {
    const original = await post('bonjour');
    await post('hello', { lang: 'en', translationOf: original._id });
    await t.store.posts.updateOne({ slug: 'hello' }, { $set: { lang: 'en', translationOf: original._id } });
    expect(await feed('/en/rss.xml')).toContain('/en/articles/hello</link>');
    expect(await feed('/en/rss.xml')).not.toContain('/articles/bonjour');
    expect(await feed()).not.toContain('/articles/hello');
  });

  it('est annoncé dans les pages du site', async () => {
    expect(await feed('/articles/visible')).toContain('type="application/rss+xml" title="Site test" href="/rss.xml"');
    expect(await feed('/categories/village')).toContain('href="/categories/village/rss.xml"');
  });
});
