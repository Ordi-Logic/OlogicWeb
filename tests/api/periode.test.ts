import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { dayIn, type Post } from '../../packages/shared/src';
import { startApp, type TestApp } from './helpers';

let t: TestApp;
const today = dayIn('America/Toronto');
const posts: Record<string, { _id: string; publishedAt: string }> = {};

beforeAll(async () => {
  t = await startApp();
  await t.admin('PUT', '/api/settings', { timeZone: 'America/Toronto' });
  const category = (await t.admin('POST', '/api/categories', { name: 'Avis' })).body;
  const periods = {
    futur: { startDate: '2999-01-01' },
    expire: { endDate: '2000-01-01' },
    debut: { startDate: today },
    fin: { endDate: today },
    libre: {},
    ancien: {},
  };
  for (const [slug, period] of Object.entries(periods))
    posts[slug] = (await t.admin('POST', '/api/posts', { title: `Billet ${slug}`, slug, status: 'published', categories: [category._id], ...period })).body;
  // Un article enregistré avant l'ajout de la période.
  const old: Partial<Post> = (await t.store.posts.findOne({ _id: posts.ancien._id }))!;
  delete old.startDate;
  delete old.endDate;
  await t.store.posts.replaceOne({ _id: posts.ancien._id }, old as Post);
});
afterAll(async () => { await t.stop(); });

const online = ['debut', 'fin', 'libre', 'ancien'];
const offline = ['futur', 'expire'];

describe('période de mise en ligne', () => {
  it('ne sert que les articles dans leur période', async () => {
    for (const slug of online) expect((await t.anon('GET', `/articles/${slug}`)).status, slug).toBe(200);
    for (const slug of offline) expect((await t.anon('GET', `/articles/${slug}`)).status, slug).toBe(404);
  });

  it.each(['/categories/avis', '/sitemap.xml', '/recherche?q=billet'])('filtre aussi %s', async (url) => {
    const { body } = await t.anon('GET', url);
    for (const slug of online) expect(body).toContain(`/articles/${slug}`);
    for (const slug of offline) expect(body).not.toContain(`/articles/${slug}`);
  });

  it("montre l'aperçu d'un article hors période", async () => {
    const res = await t.admin('GET', `/api/posts/${posts.futur._id}/preview`);
    expect(res.status).toBe(200);
    expect(res.body).toContain('pas en ligne actuellement');
  });

  it('date un article programmé du jour de sa mise en ligne', () => {
    expect(posts.futur.publishedAt).toBe('2999-01-01T12:00:00.000Z');
  });

  it('refuse une fin avant le début ou une date impossible', async () => {
    const save = (period: object) => t.admin('PUT', `/api/posts/${posts.libre._id}`, { title: 'Billet', slug: 'libre', ...period });
    expect((await save({ startDate: '2030-02-02', endDate: '2030-02-01' })).status).toBe(400);
    expect((await save({ startDate: '2030-02-30' })).status).toBe(400);
  });
});
