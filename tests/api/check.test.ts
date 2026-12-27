import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { CheckIssue } from '@ologic/shared';
import { startApp, type TestApp } from './helpers';

let t: TestApp;
beforeAll(async () => { t = await startApp(); });
afterAll(async () => { await t.stop(); });

const issues = async (): Promise<CheckIssue[]> => (await t.admin('GET', '/api/check')).body.issues;
const block = (id: string, type: string, props: object, row: number) => ({ id, type, props, layout: { desktop: { col: 1, span: 12, row, rowSpan: 1 } } });

describe('vérification du site', () => {
  it('ne signale aucun lien ni image sur un site neuf', async () => {
    expect((await issues()).filter((i) => i.kind !== 'description')).toEqual([]);
  });

  it('signale chaque genre de problème, et rien de ce qui répond', async () => {
    const page = (await t.admin('POST', '/api/pages', { title: 'Essai', slug: 'essai' })).body;
    const gone = '/media/absente/photo.png';
    const blocks = [
      block('b1', 'hero', { text: 'Titre', buttonLabel: 'Bon', buttonHref: '/essai?x=1#haut', button2Label: 'Sans lien' }, 1),
      block('b2', 'paragraph', { html: '<p><a href="/nulle-part">a</a> <a href="https://exemple.com">b</a> <a href="/">c</a> <a href="/recherche">d</a> <a href="#ici">e</a> <a href="/ancienne">f</a></p>' }, 2),
      block('b3', 'image', { images: [{ src: gone, alt: '', caption: '', href: '/brouillon' }] }, 3),
    ];
    await t.admin('POST', '/api/pages', { title: 'Brouillon', slug: 'brouillon' });
    await t.admin('POST', '/api/redirects', { from: '/ancienne', to: '/essai' });
    const draft = { ...page.draft, layout: { sections: [{ id: 's1', blocks }] } };
    expect((await t.admin('PUT', `/api/pages/${page._id}`, { version: page.version, slug: 'essai', draft })).status).toBe(200);
    expect((await issues()).filter((i) => i.id === page._id)).toEqual([]);
    await t.admin('POST', `/api/pages/${page._id}/publish`, { version: page.version + 1 });

    const menu = (await t.admin('POST', '/api/menus', { name: 'Essai', items: [{ id: 'm1', label: 'Disparue', pageId: 'inconnue' }, { id: 'm2', label: 'Libre', href: '/pas-la' }] })).body;
    const found = (await issues()).filter((i) => [page._id, menu._id].includes(i.id)).map((i) => `${i.kind} ${i.block ?? ''} ${i.detail}`.trim()).sort();
    expect(found).toEqual([
      `alt image ${gone}`,
      'button hero Sans lien',
      'description',
      `image image ${gone}`,
      'link  /pas-la',
      'link image /brouillon',
      'link paragraph /nulle-part',
      'menu  Disparue',
    ]);
  });
});
