import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ensureSidebars, upgradeData } from '../../apps/server/src/upgrade';
import { startApp, type TestApp } from './helpers';

let t: TestApp;
beforeAll(async () => {
  t = await startApp();
});
afterAll(() => t.stop());

const at = { desktop: { col: 1, span: 12, row: 1, rowSpan: 1 } };
const text = (id: string, html: string, visibility?: 'members') => ({ id: `s-${id}`, visibility, blocks: [{ id, type: 'paragraph', props: { html }, layout: at }] });
/** Enregistre puis publie, comme le fait l'éditeur. */
const publish = async (id: string, change: object) => {
  const { body } = await t.admin('GET', `/api/pages/${id}`);
  const saved = await t.admin('PUT', `/api/pages/${id}`, { version: body.version, slug: body.slug, draft: { ...body.draft, ...change } });
  expect(saved.status, JSON.stringify(saved.body)).toBe(200);
  expect((await t.admin('POST', `/api/pages/${id}/publish`, { version: saved.body.version })).status).toBe(200);
};
const visit = async (url: string) => String((await t.anon('GET', url)).body);

describe('barres latérales', () => {
  it('existent dès l’installation, vides, sans rien changer au site ni au contenu de départ', async () => {
    const pages = (await t.admin('GET', '/api/pages')).body as { _id: string; kind: string; published: boolean }[];
    expect(pages.filter((p) => p.kind.startsWith('sidebar-')).map((p) => [p._id, p.published])).toEqual([['zone-barre-droite', false], ['zone-barre-gauche', false]]);
    expect(pages.some((p) => p._id === 'page-accueil')).toBe(true);
    expect(await visit('/')).not.toContain('<aside');
  });

  it('sont ajoutées à un site existant, une seule fois', async () => {
    await t.store.pages.deleteOne({ _id: 'zone-barre-gauche' });
    await upgradeData(t.store);
    await ensureSidebars(t.store);
    expect(await t.store.pages.find({ kind: 'sidebar-left' }).toArray()).toHaveLength(1);
  });

  it('s’affichent une fois publiées, avec leur largeur et sans le contenu réservé', async () => {
    await publish('zone-barre-gauche', { sidebar: { width: 320, collapsed: true }, layout: { sections: [text('g', '<p>Texte de gauche</p>'), text('m', '<p>Secret des membres</p>', 'members')] } });
    const html = await visit('/');
    expect(html).toContain('class="ol-sidebar ol-sidebar-left ol-collapsed"');
    expect(html).toContain('--ol-sidebar-width:320px');
    expect(html).toContain('Texte de gauche');
    expect(html).not.toContain('Secret des membres');
    expect(html).not.toContain('ol-sidebar-right" ');
    // Partout : articles et recherche compris.
    for (const url of ['/articles/bienvenue', '/recherche']) expect(await visit(url), url).toContain('Texte de gauche');
  });

  it('se masquent page par page', async () => {
    await publish('zone-barre-droite', { layout: { sections: [text('d', '<p>Texte de droite</p>')] } });
    await publish('page-contact', { hideSidebars: ['left'] });
    const contact = await visit('/contact');
    expect(contact).not.toContain('Texte de gauche');
    expect(contact).toContain('Texte de droite');
    await publish('page-contact', { hideSidebars: ['left', 'right'] });
    expect(await visit('/contact')).not.toContain('<aside');
    expect(await visit('/services')).toContain('Texte de gauche');
  });

  it('ne se suppriment pas et refusent une largeur hors limites', async () => {
    expect((await t.admin('DELETE', '/api/pages/zone-barre-gauche')).status).toBe(409);
    const { body } = await t.admin('GET', '/api/pages/zone-barre-gauche');
    expect((await t.admin('PUT', '/api/pages/zone-barre-gauche', { version: body.version, slug: body.slug, draft: { ...body.draft, sidebar: { width: 5000 } } })).status).toBe(400);
  });
});
