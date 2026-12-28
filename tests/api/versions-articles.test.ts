import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApp, type TestApp } from './helpers';

let t: TestApp;
beforeAll(async () => { t = await startApp(); });
afterAll(async () => { await t.stop(); });

const newPost = async (slug: string, extra: object = {}) => (await t.admin('POST', '/api/posts', { title: slug, slug, status: 'published', ...extra })).body;
const save = async (post: { _id: string }, change: object) => (await t.admin('PUT', `/api/posts/${post._id}`, { ...post, ...change })).body;
const versions = async (post: { _id: string }) => (await t.admin('GET', `/api/posts/${post._id}/revisions`)).body as { _id: string; by: string }[];
const content = async (post: { _id: string }, rev: { _id: string }) => (await t.admin('GET', `/api/posts/${post._id}/revisions/${rev._id}`)).body;

describe('versions des articles', () => {
  it('garde chaque publication, sans les brouillons', async () => {
    const draft = await newPost('brouillon', { status: 'draft' });
    await save(draft, { title: 'Toujours brouillon' });
    expect(await versions(draft)).toEqual([]);

    const post = await newPost('nouvelle', { excerpt: 'Premier' });
    await save(post, { excerpt: 'Second', updatedAt: undefined });
    const list = await versions(post);
    expect(list).toHaveLength(2);
    expect(list[0]).toMatchObject({ by: 'Ada' });
    expect(list[0]).not.toHaveProperty('content');
    expect((await content(post, list[0]!)).excerpt).toBe('Second');
    expect((await content(post, list[1]!)).excerpt).toBe('Premier');
  });

  it('garde d’abord ce qui était en ligne avant l’arrivée des versions', async () => {
    const post = await newPost('ancien', { excerpt: 'En ligne' });
    await t.store.revisions.deleteMany({ pageId: post._id });
    await save(post, { excerpt: 'Retouché', status: 'draft' });
    const list = await versions(post);
    expect(list).toHaveLength(1);
    expect((await content(post, list[0]!)).excerpt).toBe('En ligne');
  });

  it('ne rend pas la version d’un autre article', async () => {
    const [a, b] = [await newPost('un'), await newPost('deux')];
    const [rev] = await versions(a);
    expect((await t.admin('GET', `/api/posts/${b._id}/revisions/${rev!._id}`)).status).toBe(404);
  });

  it('en garde 50 au plus', async () => {
    let post = await newPost('bavard');
    for (let n = 0; n < 52; n++) post = await save(post, { excerpt: `${n}` });
    expect(await versions(post)).toHaveLength(50);
  });

  it('les garde dans la corbeille, puis les efface avec l’article', async () => {
    const post = await newPost('jetable');
    await t.admin('DELETE', `/api/posts/${post._id}`);
    expect(await t.store.revisions.countDocuments({ pageId: post._id })).toBe(1);
    await t.admin('DELETE', `/api/trash/posts:${post._id}`);
    expect(await t.store.revisions.countDocuments({ pageId: post._id })).toBe(0);
  });
});
