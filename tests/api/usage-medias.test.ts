import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { MediaUse } from '@ologic/shared';
import { startApp, type TestApp } from './helpers';

let t: TestApp;
beforeAll(async () => { t = await startApp(); });
afterAll(async () => { await t.stop(); });

const usage = async (): Promise<Record<string, MediaUse[]>> => (await t.admin('GET', '/api/media/usage')).body;

describe('utilisation des fichiers', () => {
  it('compte les brouillons, le CSS et la corbeille, et rien de ce qui n’est pas cité', async () => {
    const page = (await t.admin('POST', '/api/pages', { title: 'Essai', slug: 'essai' })).body;
    const css = 'background: url("/media/dans-le-css/fond.png");';
    const block = { id: 'b1', type: 'paragraph', props: { html: '<p><a href="/media/dans-le-texte/guide.pdf">Guide</a></p>' }, css, layout: { desktop: { col: 1, span: 12, row: 1, rowSpan: 1 } } };
    const saved = await t.admin('PUT', `/api/pages/${page._id}`, { version: page.version, slug: 'essai', draft: { ...page.draft, layout: { sections: [{ id: 's1', blocks: [block] }] } } });
    expect(saved.status).toBe(200);

    let found = await usage();
    for (const id of ['dans-le-css', 'dans-le-texte']) expect(found[id]).toEqual([{ type: 'page', id: page._id, title: 'Essai' }]);
    expect(found['absent']).toBeUndefined();

    expect((await t.admin('DELETE', `/api/pages/${page._id}`)).status).toBe(200);
    found = await usage();
    expect(found['dans-le-texte']).toMatchObject([{ type: 'trash', title: 'Essai' }]);
  });

  it('est refusée sans connexion', async () => {
    expect((await t.anon('GET', '/api/media/usage')).status).toBe(401);
  });
});
