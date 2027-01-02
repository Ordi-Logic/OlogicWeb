import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApp, type TestApp } from './helpers';

let t: TestApp;
beforeAll(async () => { t = await startApp(); });
afterAll(() => t.stop());

const block = (id: string, type: string, props: object, extra: object = {}) => ({ id, type, props, ...extra, layout: { desktop: { col: 1, span: 12, row: 1, rowSpan: 1 } } });
const tabs = { tabs: [{ id: 't1', label: 'Horaire' }] };
const inside = (id: string) => ({ parent: { id, tab: 't1' } });

describe('onglets', () => {
  it('nettoie le contenu des onglets, écarte les orphelins et cache ce qui est réservé', async () => {
    const page = (await t.admin('POST', '/api/pages', { title: 'Club' })).body;
    const blocks = [
      block('o', 'tabs', tabs),
      block('p', 'paragraph', { html: '<p onclick="x()">Ouvert le <strong>zinzolin</strong></p>' }, inside('o')),
      block('perdu', 'paragraph', { html: '<p>Perdu</p>' }, inside('rien')),
      block('r', 'tabs', tabs, { visibility: 'members' }),
      block('s', 'paragraph', { html: '<p>Code secret zirconium</p>' }, inside('r')),
    ];
    const saved = await t.admin('PUT', `/api/pages/${page._id}`, { version: page.version, slug: page.slug, draft: { ...page.draft, layout: { sections: [{ id: 'z', blocks }] } } });
    expect(saved.status).toBe(200);
    const kept = saved.body.draft.layout.sections[0].blocks;
    expect(kept.map((b: { id: string }) => b.id)).toEqual(['o', 'p', 'r', 's']);
    expect(kept[1]).toMatchObject({ parent: { id: 'o', tab: 't1' }, props: { html: '<p>Ouvert le <strong>zinzolin</strong></p>' } });
    expect((await t.admin('POST', `/api/pages/${page._id}/publish`, { version: saved.body.version })).status).toBe(200);

    const html = String((await t.anon('GET', `/${page.slug}`)).body);
    expect(html).toContain('role="tabpanel"');
    expect(html).toContain('zinzolin');
    expect(html).not.toContain('zirconium');
    expect(String((await t.anon('GET', '/recherche?q=zinzolin')).body)).toContain('Club');
    expect(String((await t.anon('GET', '/recherche?q=zirconium')).body)).toContain('Aucun résultat');
  });
});
