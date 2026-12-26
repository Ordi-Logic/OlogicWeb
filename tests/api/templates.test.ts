import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApp, type TestApp } from './helpers';

let t: TestApp;
beforeAll(async () => { t = await startApp(); });
afterAll(async () => { await t.stop(); });

const at = (row: number) => ({ desktop: { col: 1, span: 12, row, rowSpan: 1 } });
const layout = (...blocks: object[]) => ({ sections: [{ id: 's1', blocks: blocks.map((b, i) => ({ layout: at(i + 1), ...b })) }] });
const fields = [{ key: 'lieu', label: 'Lieu', type: 'text' }];
const content = (text: string) => layout({ id: 'p', type: 'paragraph', props: { html: `<p>${text} {{lieu}}</p><script>alert(1)</script>` } });
const createTemplate = async (name: string, sync: boolean, text = 'Rendez-vous :') =>
  (await t.admin('POST', '/api/blockTemplates', { name, sync, fields, layout: content(text) })).body;
const instance = (id: string, template: { _id: string; sync: boolean; layout: object }, lieu: string) => ({
  id, type: 'modele', props: { templateId: template._id, values: { lieu }, frozen: template.sync ? null : { fields, layout: template.layout, css: '' } },
});
const createPost = async (title: string, blocks: object[], status = 'published') =>
  t.admin('POST', '/api/posts', { title, slug: title.toLowerCase().replace(/\W+/g, '-'), status, layout: layout(...blocks) });

describe('articles en blocs', () => {
  it('affiche les blocs, avec leurs variables, et nettoie leur HTML', async () => {
    const res = await createPost('En blocs', [{ id: 'a', type: 'title', props: { text: 'Premier titre' } }, { id: 'b', type: 'paragraph', props: { html: '<p>Sur {{site}}</p><script>x()</script>' } }]);
    expect(res.status).toBe(200);
    expect(JSON.stringify(res.body)).not.toContain('<script');
    const page = (await t.anon('GET', '/articles/en-blocs')).body;
    expect(page).toContain('Premier titre');
    expect(page).toContain('Sur Site test');
    expect(page).toContain('.b-b{grid-column:1/span 12');
  });
  it('garde l’affichage d’un ancien article en texte', async () => {
    await t.admin('POST', '/api/posts', { title: 'Ancien', slug: 'ancien', status: 'published', html: '<p>Texte <strong>ancien</strong></p>' });
    expect((await t.anon('GET', '/articles/ancien')).body).toContain('<div class="ol-text"><p>Texte <strong>ancien</strong></p></div>');
  });
  it('montre le brouillon en aperçu aux seuls comptes', async () => {
    const post = (await createPost('Secret', [{ id: 'a', type: 'title', props: { text: 'Pas encore public' } }], 'draft')).body;
    expect((await t.anon('GET', '/articles/secret')).status).toBe(404);
    expect((await t.anon('GET', `/api/posts/${post._id}/preview`)).status).toBe(401);
    expect((await t.admin('GET', `/api/posts/${post._id}/preview`)).body).toContain('Pas encore public');
  });
});

describe('blocs modèles', () => {
  it('suit le modèle ou garde sa copie, dans les articles, les pages et la recherche', async () => {
    const followed = await createTemplate('Suivi', true);
    const fixed = await createTemplate('Figé', false);
    expect(JSON.stringify(followed)).not.toContain('<script');
    await createPost('Activités', [instance('a', followed, 'Gymnase'), instance('b', fixed, 'Bibliothèque')]);
    const page = (await t.admin('POST', '/api/pages', { title: 'Horaire' })).body;
    const saved = (await t.admin('PUT', `/api/pages/${page._id}`, { version: page.version, slug: page.slug, draft: { ...page.draft, layout: layout(instance('a', followed, 'Aréna')) } })).body;
    await t.admin('POST', `/api/pages/${page._id}/publish`, { version: saved.version });

    for (const m of [followed, fixed]) await t.admin('PUT', `/api/blockTemplates/${m._id}`, { ...m, layout: content('Nouveau format :') });
    const post = (await t.anon('GET', '/articles/activit-s')).body;
    expect(post).toContain('Nouveau format : Gymnase');
    expect(post).toContain('Rendez-vous : Bibliothèque');
    expect((await t.anon('GET', '/horaire')).body).toContain('Nouveau format : Aréna');
    expect((await t.anon('GET', '/recherche?q=Ar%C3%A9na')).body).toContain('href="/horaire"');
    expect((await t.anon('GET', '/recherche?q=Gymnase')).body).toContain('href="/articles/activit-s"');

    // Seuls les blocs qui suivent un modèle empêchent de le supprimer.
    const refused = await t.admin('DELETE', `/api/blockTemplates/${followed._id}`);
    expect(refused.status).toBe(409);
    expect(refused.body.error).toContain('Horaire');
    expect(refused.body.error).toContain('Activités');
    expect((await t.admin('DELETE', `/api/blockTemplates/${fixed._id}`)).status).toBe(200);
    expect((await t.anon('GET', '/articles/activit-s')).body).toContain('Rendez-vous : Bibliothèque');
  });

  it('nettoie la copie qu’un bloc figé transporte', async () => {
    const m = await createTemplate('À nettoyer', false);
    const block = instance('a', m, 'ici');
    block.props.frozen!.layout = content('x');
    expect(JSON.stringify((await createPost('Copie', [block])).body)).not.toContain('<script');
  });

  it('ne montre pas à un visiteur les blocs réservés d’un modèle', async () => {
    const m = (await t.admin('POST', '/api/blockTemplates', { name: 'Mixte', layout: layout({ id: 'o', type: 'title', props: { text: 'Ouvert à tous' } }, { id: 'r', type: 'title', props: { text: 'Code confidentiel' }, visibility: 'members' }) })).body;
    await createPost('Mixte', [{ id: 'a', type: 'modele', props: { templateId: m._id } }]);
    const visitor = (await t.anon('GET', '/articles/mixte')).body;
    expect(visitor).toContain('Ouvert à tous');
    expect(visitor).not.toContain('confidentiel');
    expect((await t.anon('GET', '/recherche?q=confidentiel')).body).not.toContain('/articles/mixte');
    expect((await t.admin('GET', '/articles/mixte')).body).toContain('Code confidentiel');
  });

  it('exporte un article avec son modèle, puis le réimporte', async () => {
    const m = await createTemplate('Voyageur', true);
    const post = (await createPost('Voyage', [instance('a', m, 'Québec')])).body;
    const file = (await t.admin('GET', `/api/export?scope=posts&id=${post._id}`)).body;
    expect(file.data.blockTemplates.map((x: { _id: string }) => x._id)).toEqual([m._id]);
    await t.admin('DELETE', `/api/posts/${post._id}`);
    await t.admin('DELETE', `/api/blockTemplates/${m._id}`);
    expect((await t.admin('POST', '/api/import', { file, mode: 'merge', onConflict: 'overwrite' })).status).toBe(200);
    expect((await t.anon('GET', '/articles/voyage')).body).toContain('Rendez-vous : Québec');
  });
});
