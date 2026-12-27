import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { CheckIssue } from '@ologic/shared';
import { startApp, type TestApp } from './helpers';

let t: TestApp;
beforeAll(async () => { t = await startApp(); });
afterAll(async () => { await t.stop(); });

const block = (id: string, type: string, props: object, row: number) => ({ id, type, props, layout: { desktop: { col: 1, span: 12, row, rowSpan: 1 } } });

describe('bloc en erreur', () => {
  it('est laissé vide sans faire tomber la page, et la vérification le signale', async () => {
    const page = (await t.admin('POST', '/api/pages', { title: 'Essai', slug: 'essai' })).body;
    const blocks = [block('b1', 'paragraph', { html: '<p>Avant le bloc</p>' }, 1), block('b2', 'cards', {}, 2), block('b3', 'paragraph', { html: '<p>Après le bloc</p>' }, 3)];
    const saved = await t.admin('PUT', `/api/pages/${page._id}`, { version: page.version, slug: 'essai', draft: { ...page.draft, layout: { sections: [{ id: 's1', blocks }] } } });
    expect((await t.admin('POST', `/api/pages/${page._id}/publish`, { version: saved.body.version })).status).toBe(200);
    // L'enregistrement valide les réglages : seule une écriture directe (donnée ancienne ou abîmée) les rend illisibles.
    const { published } = (await t.store.pages.findOne({ _id: page._id }))!;
    published!.layout.sections[0].blocks[1].props = { items: 5 };
    await t.store.pages.findOneAndUpdate({ _id: page._id }, { $set: { published } }, { returnDocument: 'after' });

    const shown = await t.anon('GET', '/essai');
    expect(shown.status).toBe(200);
    expect(shown.body).toContain('Avant le bloc');
    expect(shown.body).toContain('Après le bloc');

    expect((await t.anon('GET', '/recherche?q=avant')).status).toBe(200);
    const report = await t.admin('GET', '/api/check');
    expect(report.status).toBe(200);
    expect((report.body.issues as CheckIssue[]).filter((i) => i.kind === 'block')).toMatchObject([{ id: page._id, block: 'cards' }]);
  });
});
