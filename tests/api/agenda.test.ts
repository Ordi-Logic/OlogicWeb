import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApp, type TestApp } from './helpers';

let t: TestApp;
beforeAll(async () => { t = await startApp(); });
afterAll(() => t.stop());

const block = (id: string, type: string, row: number, props: object, extra: object = {}) => ({ id, type, props, ...extra, layout: { desktop: { col: 1, span: 12, row, rowSpan: 1 } } });

async function publish(title: string, blocks: object[]) {
  const page = (await t.admin('POST', '/api/pages', { title })).body;
  const saved = await t.admin('PUT', `/api/pages/${page._id}`, { version: page.version, slug: page.slug, draft: { ...page.draft, layout: { sections: [{ id: 's', blocks }] } } });
  expect(saved.status).toBe(200);
  expect((await t.admin('POST', `/api/pages/${page._id}/publish`, { version: saved.body.version })).status).toBe(200);
}

describe('annonce et agenda', () => {
  it('ne sert ni ne laisse chercher ce qui est hors période', async () => {
    await publish('Avis', [
      block('a', 'announcement', 1, { text: 'Tempête rubis' }),
      block('b', 'announcement', 2, { text: 'Secret saphir', startDate: '2999-01-01' }),
      block('c', 'announcement', 3, { text: 'Vieux topaze', endDate: '2000-01-01' }),
      block('d', 'events', 4, { items: [{ title: 'Gala émeraude', date: '2999-05-01' }, { title: 'Bal opale', date: '2000-05-01' }] }),
    ]);
    const { body } = await t.anon('GET', '/avis');
    expect(body).toContain('Tempête rubis');
    expect(body).toContain('Gala émeraude');
    for (const gone of ['saphir', 'topaze', 'opale']) expect(body, gone).not.toContain(gone);
    const found = async (q: string) => String((await t.anon('GET', `/recherche?q=${q}`)).body).includes('href="/avis"');
    expect(await found('rubis')).toBe(true);
    expect(await found('emeraude')).toBe(true);
    for (const q of ['saphir', 'topaze', 'opale']) expect(await found(q), q).toBe(false);
  });

  it('écarte les événements passés d’une collection avant la limite de la source', async () => {
    const type = (await t.admin('POST', '/api/contentTypes', { name: 'Activités', fields: [{ key: 'nom', label: 'Nom', type: 'text', required: true }, { key: 'jour', label: 'Jour', type: 'date' }] })).body;
    // Les plus récemment créées, en tête par défaut, sont les passées et la plus lointaine.
    for (const [nom, jour] of [['Proche', '2999-01-01'], ['Suivante', '2999-02-01'], ['Lointaine', '2999-12-01'], ['Passée', '2000-01-01']])
      expect((await t.admin('POST', '/api/entries', { typeId: type._id, values: { nom, jour }, status: 'published' })).status).toBe(200);
    const binding = { kind: 'collection', sourceId: type._id, limit: 2, map: { title: 'nom', date: 'jour' } };
    const rows = async (props: object) => (await t.admin('POST', '/api/editor/data', { blocks: [{ id: 'e', type: 'events', binding, props }] })).body.data.e.map((r: { title: string }) => r.title);
    expect(await rows({})).toEqual(['Proche', 'Suivante']);
    await publish('Activites', [block('e', 'events', 1, {}, { binding })]);
    const { body } = await t.anon('GET', '/activites');
    expect(body).toContain('Proche');
    expect(body).toContain('Suivante');
    expect(body).not.toContain('Passée');
  });
});
