import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { purgeTrash } from '../../apps/server/src/trash';
import { startApp, type TestApp } from './helpers';

let t: TestApp;
beforeAll(async () => { t = await startApp(); });
afterAll(async () => { await t.stop(); });

const newPage = async (title: string) => (await t.admin('POST', '/api/pages', { title })).body;
const publish = async (page: { _id: string; version: number }) => (await t.admin('POST', `/api/pages/${page._id}/publish`, { version: page.version })).body;
const newPost = async (slug: string, extra: object = {}) => (await t.admin('POST', '/api/posts', { title: slug, slug, status: 'published', ...extra })).body;
const inTrash = async () => (await t.admin('GET', '/api/trash')).body as { _id: string; title: string; by: string }[];

describe('corbeille', () => {
  it('retire une page du site, puis la restaure en brouillon avec ses versions', async () => {
    const page = await publish(await newPage('Atelier'));
    expect((await t.admin('DELETE', `/api/pages/${page._id}`)).status).toBe(200);
    expect((await t.anon('GET', '/atelier')).status).toBe(404);
    expect((await t.admin('GET', `/api/pages/${page._id}`)).status).toBe(404);
    expect(await inTrash()).toMatchObject([{ _id: `pages:${page._id}`, title: 'Atelier', by: 'Ada' }]);

    expect((await t.admin('POST', `/api/trash/pages:${page._id}/restore`)).status).toBe(200);
    const back = (await t.admin('GET', `/api/pages/${page._id}`)).body;
    expect(back).toMatchObject({ slug: 'atelier', published: null, version: page.version + 1 });
    expect((await t.anon('GET', '/atelier')).status).toBe(404);
    expect((await t.admin('GET', `/api/pages/${page._id}/revisions`)).body).toHaveLength(1);
    expect(await inTrash()).toEqual([]);
  });

  it('donne une autre adresse si la sienne a été reprise', async () => {
    const page = await newPage('Équipe');
    await t.admin('DELETE', `/api/pages/${page._id}`);
    await newPage('Équipe');
    await t.admin('POST', `/api/trash/pages:${page._id}/restore`);
    expect((await t.admin('GET', `/api/pages/${page._id}`)).body.slug).toBe('equipe-2');
  });

  it('restaure un article en brouillon, sans les catégories disparues', async () => {
    const category = (await t.admin('POST', '/api/categories', { name: 'Éphémère' })).body;
    const post = await newPost('billet', { categories: [category._id] });
    await t.admin('DELETE', `/api/posts/${post._id}`);
    expect((await t.anon('GET', '/articles/billet')).status).toBe(404);
    await t.admin('DELETE', `/api/categories/${category._id}`);
    await newPost('billet');
    expect((await t.admin('POST', `/api/trash/posts:${post._id}/restore`)).status).toBe(200);
    expect((await t.admin('GET', `/api/posts/${post._id}`)).body).toMatchObject({ slug: 'billet-2', status: 'draft', categories: [] });
  });

  it('garde un bloc modèle suivi par un élément de la corbeille', async () => {
    const model = (await t.admin('POST', '/api/blockTemplates', { name: 'Annonce', sync: true, fields: [], layout: { sections: [] } })).body;
    const block = { id: 'b1', type: 'modele', props: { templateId: model._id, values: {}, frozen: null }, layout: { desktop: { col: 1, row: 1, span: 12, rowSpan: 1 } } };
    const post = await newPost('annonce', { layout: { sections: [{ id: 's1', blocks: [block] }] } });
    await t.admin('DELETE', `/api/posts/${post._id}`);
    const refused = await t.admin('DELETE', `/api/blockTemplates/${model._id}`);
    expect(refused.status).toBe(409);
    expect(refused.body.error).toContain('corbeille');
    await t.admin('DELETE', `/api/trash/posts:${post._id}`);
    expect((await t.admin('DELETE', `/api/blockTemplates/${model._id}`)).status).toBe(200);
  });

  it('réserve la restauration et l’effacement aux comptes qui écrivent', async () => {
    const post = await newPost('prive');
    await t.admin('DELETE', `/api/posts/${post._id}`);
    const reader = await t.addUser('lecture');
    expect((await reader('GET', '/api/trash')).status).toBe(200);
    expect((await reader('POST', `/api/trash/posts:${post._id}/restore`)).status).toBe(403);
    expect((await reader('DELETE', '/api/trash')).status).toBe(403);
    expect((await t.anon('GET', '/api/trash')).status).toBe(401);
    expect((await t.admin('DELETE', `/api/db/trash?id="posts:${post._id}"`)).status).toBe(403);
  });

  it('efface après 30 jours, versions comprises', async () => {
    await t.admin('DELETE', '/api/trash');
    const page = await publish(await newPage('Ancienne'));
    await t.admin('DELETE', `/api/pages/${page._id}`);
    await purgeTrash(t.store, Date.now() + 29 * 86400_000);
    expect(await inTrash()).toHaveLength(1);
    await purgeTrash(t.store, Date.now() + 31 * 86400_000);
    expect(await inTrash()).toEqual([]);
    expect(await t.store.revisions.countDocuments({ pageId: page._id })).toBe(0);
  });
});
