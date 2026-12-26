import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { excerptOf } from '../../apps/server/src/search';
import { startApp, type TestApp } from './helpers';

let t: TestApp;
let member: TestApp['admin'];
beforeAll(async () => {
  t = await startApp();
  member = await t.addUser('membre');
});
afterAll(() => t.stop());

const block = (id: string, type: string, row: number, props: object, extra: object = {}) => ({ id, type, props, ...extra, layout: { desktop: { col: 1, span: 12, row, rowSpan: 1 } } });

async function addPage(title: string, sections: object[], { publish = true, ...content }: { publish?: boolean; visibility?: string; seo?: object } = {}) {
  const page = (await t.admin('POST', '/api/pages', { title })).body;
  const saved = await t.admin('PUT', `/api/pages/${page._id}`, { version: page.version, slug: page.slug, draft: { ...page.draft, ...content, layout: { sections } } });
  expect(saved.status).toBe(200);
  if (publish) expect((await t.admin('POST', `/api/pages/${page._id}/publish`, { version: saved.body.version })).status).toBe(200);
  return page.slug as string;
}
const addPost = async (title: string, html: string, status = 'published') => expect((await t.admin('POST', '/api/posts', { title, slug: `a-${Math.random().toString(36).slice(2, 10)}`, html, status })).status).toBe(200);

const find = async (q: string, as = t.anon, extra = '') => String((await as('GET', `/recherche?q=${encodeURIComponent(q)}${extra}`)).body);
/** Titres des résultats, sans l'en-tête ni le pied de page. */
const titles = async (q: string, as = t.anon, extra = '') => [...(await find(q, as, extra)).matchAll(/<h2><a href="[^"]*">([^<]*)<\/a><\/h2>/g)].map((m) => m[1]);

describe('recherche', () => {
  it('ignore les accents et la casse, et demande tous les mots', async () => {
    await addPage('Menuiserie', [{ id: 's', blocks: [block('p', 'paragraph', 1, { html: '<p>Une <strong>Ébé</strong>nisterie à l’ancienne : chêne &amp; hêtre, œuvres sur mesure.</p>' })] }]);
    expect(await titles('EBENISTERIE chene')).toEqual(['Menuiserie']);
    expect(await titles("l'ancienne oeuvres")).toEqual(['Menuiserie']);
    expect(await titles('ébénisterie acajou')).toEqual([]);
    expect(await find('acajou')).toContain('Aucun résultat');
    expect(await find('hêtre')).toContain('chêne &amp; hêtre');
    // Les balises et leurs attributs ne sont pas du contenu.
    expect(await titles('strong')).toEqual([]);
  });

  it('trouve les éléments de liste et les articles, titre en premier', async () => {
    await addPage('Questions', [{ id: 's', blocks: [block('a', 'accordion', 1, { items: [{ question: 'Livrez-vous le zirconium ?', answer: '<p>Oui.</p>' }] })] }]);
    await addPost('Zirconium', '<p>Présentation.</p>');
    await addPost('Autre', '<p>Sur le zirconium.</p>');
    expect(await titles('zirconium')).toEqual(['Zirconium', 'Autre', 'Questions']);
  });

  it('ignore les brouillons et les pages exclues des moteurs', async () => {
    const blocks = [{ id: 's', blocks: [block('t', 'title', 1, { text: 'quartz' })] }];
    await addPage('Ébauche', blocks, { publish: false });
    await addPage('Discrète', blocks, { seo: { noindex: true } });
    await addPost('Non publié', '<p>quartz</p>', 'draft');
    expect(await titles('quartz', t.admin)).toEqual([]);
  });

  it('cache le contenu réservé aux visiteurs', async () => {
    await addPage('Privée', [{ id: 's', blocks: [block('t', 'title', 1, { text: 'obsidienne' })] }], { visibility: 'members' });
    await addPage('Mixte', [
      { id: 'a', blocks: [block('b', 'title', 1, { text: 'obsidienne' }, { visibility: 'members' })] },
      { id: 'c', visibility: 'members', blocks: [block('d', 'title', 1, { text: 'obsidienne' })] },
    ]);
    expect(await titles('obsidienne')).toEqual([]);
    expect((await titles('obsidienne', member)).sort()).toEqual(['Mixte', 'Privée']);
  });

  it('affiche dix résultats par page et échappe la demande', async () => {
    for (let n = 1; n <= 12; n++) await addPost(`Basalte ${n}`, '<p>Texte</p>');
    expect(await titles('basalte')).toHaveLength(10);
    expect(await titles('basalte', t.anon, '&page=2')).toHaveLength(2);
    expect(await find('basalte')).toContain('href="?q=basalte&amp;page=2"');
    const body = await find('"><script>alert(1)</script>');
    expect(body).not.toContain('<script>alert');
    expect(body).toContain('&lt;script&gt;');
  });

  it('affiche le formulaire sans demande et réserve l’adresse', async () => {
    const empty = await t.anon('GET', '/recherche');
    expect(empty.status).toBe(200);
    expect(empty.body).toContain('action="/recherche"');
    expect(empty.body).not.toContain('role="status"');
    expect((await t.admin('POST', '/api/pages', { title: 'x', slug: 'recherche' })).status).toBe(400);
    expect((await t.admin('POST', '/api/pages', { title: 'Recherche' })).body.slug).toBe('page-recherche');
  });

  it('coupe l’extrait autour du mot trouvé', () => {
    const text = `${'avant '.repeat(60)}Émeraude ${'après '.repeat(60)}`;
    const excerpt = excerptOf(text, ['emeraude']);
    expect(excerpt).toMatch(/^… avant .*Émeraude après.* …$/);
    expect(excerpt.length).toBeLessThan(190);
  });
});
