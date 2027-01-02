import { expect, PASSWORD, test } from './fixtures';

// Serveur à part : ses nombreuses connexions ne s'ajoutent pas à celles d'autres fichiers.
test.use({ isolate: 'site' });

test('formulaire, avec et sans JavaScript', async ({ admin, ready, browser }) => {
  const fill = async (js: boolean) => {
    const ctx = await browser.newContext({ javaScriptEnabled: js });
    const p = await ctx.newPage();
    await p.goto(`${ready.url}/contact`);
    await p.getByLabel('Nom').fill(js ? 'Avec script' : 'Sans script');
    await p.getByLabel('Courriel').fill('visiteur@test.ca');
    await p.getByLabel('Message').fill('Bonjour');
    await p.getByRole('button', { name: 'Envoyer le message' }).click();
    await expect(p.getByText('Merci, votre message a bien été envoyé.')).toBeVisible();
    await ctx.close();
  };
  await fill(true);
  await fill(false);
  await admin.goto(`${ready.url}/admin/formulaires/form-contact/reponses`);
  await expect(admin.getByRole('cell', { name: 'Avec script' })).toBeVisible();
  await expect(admin.getByRole('cell', { name: 'Sans script' })).toBeVisible();
});

test('le niveau lecture ne peut rien modifier', async ({ admin, ready, browser }) => {
  await admin.goto(`${ready.url}/admin/utilisateurs`);
  await admin.getByRole('button', { name: 'Nouvel utilisateur' }).click();
  await admin.getByLabel('Nom').fill('Léo');
  await admin.getByLabel('Courriel').fill('leo@test.ca');
  const roles = admin.getByRole('group', { name: 'Rôles' });
  await roles.locator('summary').click();
  await roles.getByRole('checkbox', { name: 'Gestionnaire du site web' }).uncheck();
  await roles.getByRole('checkbox', { name: 'Lecture' }).check();
  await admin.getByLabel('Premier accès').selectOption('manual');
  await admin.getByLabel('Mot de passe').fill(PASSWORD);
  await admin.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(admin.getByRole('cell', { name: 'leo@test.ca' })).toBeVisible();

  const ctx = await browser.newContext();
  const p = await ctx.newPage();
  await p.request.post(`${ready.url}/api/auth/login`, { data: { email: 'leo@test.ca', password: PASSWORD } });
  await p.goto(`${ready.url}/admin/pages`);
  await expect(p.getByRole('link', { name: 'Accueil', exact: true })).toBeVisible();
  await expect(p.getByRole('button', { name: 'Nouvelle page' })).toHaveCount(0);
  await expect(p.getByRole('link', { name: 'Utilisateurs' })).toHaveCount(0);
  await p.goto(`${ready.url}/admin/pages/page-accueil`);
  await expect(p.getByText('Lecture seule')).toBeVisible();
  await expect(p.getByRole('button', { name: 'Publier' })).toHaveCount(0);
  await p.frameLocator('iframe').locator('.ol-b-title').first().click();
  await expect(p.getByLabel('Texte', { exact: true })).toBeDisabled();
  await ctx.close();
});

test('changer de thème, exporter puis importer', async ({ admin, ready }) => {
  // Bouton de mise à jour, avec une réponse simulée pour ne pas dépendre de GitHub. Placé ici pour éviter une connexion de plus, limitée à 10 par minute.
  await admin.route('**/api/update', (route) => route.fulfill({ json: { current: '0.1.0', latest: { version: 'v0.2.0', name: 'Version 0.2.0', notes: 'Carrousel', url: 'https://github.com/Ordi-Logic/OlogicWeb/releases/tag/v0.2.0', publishedAt: null, newer: true } } }));
  await admin.goto(`${ready.url}/admin/reglages#mises-a-jour`);
  await admin.getByRole('button', { name: 'Vérifier les mises à jour' }).click();
  await expect(admin.getByText('La version v0.2.0 est disponible.')).toBeVisible();
  await expect(admin.getByRole('link', { name: 'Voir la Release sur GitHub' })).toHaveAttribute('href', /tag\/v0\.2\.0$/);

  await admin.goto(`${ready.url}/admin/themes`);
  await admin.getByRole('button', { name: 'Ajouter Techno sombre' }).click();
  await admin.locator('.theme-card', { hasText: 'Techno sombre' }).getByRole('button', { name: 'Activer' }).click();
  await expect(admin.getByText('Thème « Techno sombre » activé')).toBeVisible();
  const home = await admin.request.get(ready.url);
  expect(await home.text()).toContain('--bg:#0f1624');

  await admin.goto(`${ready.url}/admin/transfert`);
  const [download] = await Promise.all([admin.waitForEvent('download'), admin.getByRole('button', { name: 'Exporter le site' }).click()]);
  const path = await download.path();
  await admin.request.put(`${ready.url}/api/settings`, { data: { siteName: 'Nom changé' } });
  await admin.locator('input[type=file]').setInputFiles({ name: 'site.json', mimeType: 'application/json', buffer: (await import('node:fs')).readFileSync(path) });
  await admin.getByLabel('Remplacer tout le contenu du site').check();
  await admin.getByRole('button', { name: 'Importer' }).click();
  await admin.getByRole('button', { name: 'Remplacer' }).click();
  await expect(admin.getByText('Import terminé')).toBeVisible();
  expect((await (await admin.request.get(`${ready.url}/api/settings`)).json()).siteName).toBe('Atelier Nord');
  await expect(admin.getByText('Avant import')).toBeVisible();
});

test('bannière, cartes, accordéon et vidéo au clic', async ({ admin, ready, problems, browser }) => {
  const api = async (method: 'post' | 'put', path: string, data: object) => {
    const res = await admin.request[method](`${ready.url}/api/${path}`, { data });
    expect(res.ok(), await res.text()).toBe(true);
    return res.json();
  };
  const page = await api('post', 'pages', { title: 'Vitrine' });
  const block = (id: string, type: string, row: number, props: object) => ({ id, type, props, layout: { desktop: { col: 1, span: 12, row, rowSpan: 1 } } });
  const blocks = [
    block('h', 'hero', 1, { text: 'Notre atelier', buttonLabel: 'Nous écrire', buttonHref: '/contact' }),
    block('c', 'cards', 2, { items: [{ title: 'Premier atout' }, { title: 'Deuxième atout' }] }),
    block('a', 'accordion', 3, { items: [{ question: 'Ouvert le samedi ?', answer: '<p>Oui, le matin.</p>' }] }),
    block('v', 'video', 4, { url: 'https://youtu.be/dQw4w9WgXcQ', title: 'Visite' }),
  ];
  const saved = await api('put', `pages/${page._id}`, { version: page.version, slug: page.slug, draft: { ...page.draft, layout: { sections: [{ id: 's1', blocks }] } } });
  await api('post', `pages/${page._id}/publish`, { version: saved.version });

  const ctx = await browser.newContext();
  const visitor = await ctx.newPage();
  const external: string[] = [];
  // Le lecteur est remplacé par une page vide : le test ne dépend pas d'Internet.
  await visitor.route(/youtube|vimeo/, (route) => { external.push(route.request().url()); return route.fulfill({ contentType: 'text/html', body: '' }); });
  await visitor.goto(`${ready.url}/${page.slug}`);
  await expect(visitor.getByRole('heading', { name: 'Notre atelier', level: 1 })).toBeVisible();
  await expect(visitor.getByRole('heading', { name: 'Deuxième atout' })).toBeVisible();
  await expect(visitor.getByText('Oui, le matin.')).toBeHidden();
  await visitor.getByText('Ouvert le samedi ?').click();
  await expect(visitor.getByText('Oui, le matin.')).toBeVisible();
  expect(external).toEqual([]);
  await visitor.getByRole('link', { name: /Lire/ }).click();
  await expect(visitor.locator('iframe[title="Visite"]')).toHaveAttribute('src', 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1');
  await expect.poll(() => external.length).toBe(1);
  await ctx.close();
  expect(problems).toEqual([]);
});

test('carrousel manuel et automatique', async ({ admin, ready, problems, browser }) => {
  const api = async (method: 'post' | 'put', path: string, data: object) => {
    const res = await admin.request[method](`${ready.url}/api/${path}`, { data });
    expect(res.ok(), await res.text()).toBe(true);
    return res.json();
  };
  const page = await api('post', 'pages', { title: 'Photos' });
  const images = ['ville', 'plante', 'vagues', 'formes'].map((name) => ({ src: `/assets/demo/${name}.svg`, alt: name }));
  const block = (id: string, row: number, props: object) => ({ id, type: 'carousel', props: { images, ...props }, layout: { desktop: { col: 1, span: 12, row, rowSpan: 1 } } });
  const blocks = [block('m', 1, {}), block('a', 2, { mode: 'auto', delay: 2 })];
  const saved = await api('put', `pages/${page._id}`, { version: page.version, slug: page.slug, draft: { ...page.draft, layout: { sections: [{ id: 's1', blocks }] } } });
  await api('post', `pages/${page._id}/publish`, { version: saved.version });

  const ctx = await browser.newContext();
  const visitor = await ctx.newPage();
  await visitor.goto(`${ready.url}/${page.slug}`);
  const manual = visitor.locator('.b-m .ol-carousel');
  const auto = visitor.locator('.b-a .ol-carousel');
  const current = (c: typeof manual) => c.locator('[aria-current="true"]');
  await manual.getByRole('button', { name: 'Image suivante' }).click();
  await expect(current(manual)).toHaveAccessibleName('Image 2');
  await expect(manual.getByRole('img', { name: 'plante' })).toBeInViewport({ ratio: 0.9 });
  await manual.getByRole('button', { name: 'Image précédente' }).click();
  await manual.getByRole('button', { name: 'Image précédente' }).click();
  await expect(current(manual)).toHaveAccessibleName('Image 4');
  await expect(manual.getByRole('img', { name: 'formes' })).toBeInViewport({ ratio: 0.9 });
  // Le retour à la première image traverse toutes les autres sans s'arrêter en chemin.
  await manual.getByRole('button', { name: 'Image suivante' }).click();
  await expect(manual.getByRole('img', { name: 'ville' })).toBeInViewport({ ratio: 0.9 });
  await expect(current(manual)).toHaveAccessibleName('Image 1');

  await auto.scrollIntoViewIfNeeded();
  await visitor.mouse.move(0, 0);
  await expect(current(auto)).toHaveAccessibleName('Image 2', { timeout: 6000 });
  await auto.getByRole('button', { name: 'Pause' }).click();
  await expect(auto.getByRole('button', { name: 'Lecture' })).toBeVisible();
  await expect(current(manual)).toHaveAccessibleName('Image 1');
  await ctx.close();
  expect(problems).toEqual([]);
});

test('liens de partage et copie du lien', async ({ admin, ready, problems, browser }) => {
  const api = async (method: 'post' | 'put', path: string, data: object) => {
    const res = await admin.request[method](`${ready.url}/api/${path}`, { data });
    expect(res.ok(), await res.text()).toBe(true);
    return res.json();
  };
  const page = await api('post', 'pages', { title: 'Nouvelles' });
  const block = { id: 'p', type: 'share', props: {}, layout: { desktop: { col: 1, span: 12, row: 1, rowSpan: 1 } } };
  const saved = await api('put', `pages/${page._id}`, { version: page.version, slug: page.slug, draft: { ...page.draft, layout: { sections: [{ id: 's1', blocks: [block] }] } } });
  await api('post', `pages/${page._id}/publish`, { version: saved.version });

  const ctx = await browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'] });
  const visitor = await ctx.newPage();
  const address = `${ready.url}/${page.slug}`;
  await visitor.goto(`${address}?utm=1`);
  await expect(visitor.getByRole('link', { name: 'Facebook' })).toHaveAttribute('href', `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(address)}`);
  await visitor.getByRole('button', { name: 'Copier le lien' }).click();
  await expect(visitor.getByRole('status')).toHaveText('Lien copié');
  expect(await visitor.evaluate(() => navigator.clipboard.readText())).toBe(address);
  await ctx.close();
  expect(problems).toEqual([]);
});

test('l’éditeur ajoute et remplit un accordéon', async ({ admin, ready, problems }) => {
  const res = await admin.request.post(`${ready.url}/api/pages`, { data: { title: 'Aide' } });
  const page = (await res.json()) as { _id: string };
  await admin.goto(`${ready.url}/admin/pages/${page._id}`);
  const canvas = admin.frameLocator('iframe[title="Aperçu du site"]');
  for (const type of ['hero', 'cards', 'video', 'accordion']) await admin.locator(`[data-type="${type}"]`).click();
  await admin.getByRole('button', { name: 'Ajouter : question' }).click();
  await admin.getByLabel('Question', { exact: true }).nth(1).fill('Livrez-vous ?');
  await expect(canvas.getByText('Livrez-vous ?')).toBeVisible();
  await admin.getByRole('textbox', { name: 'Réponse' }).nth(1).fill('Partout.');
  await admin.getByRole('button', { name: 'Monter : question 2' }).click();
  await expect(canvas.locator('summary').first()).toHaveText('Livrez-vous ?');
  await expect(admin.getByRole('textbox', { name: 'Réponse' }).first()).toHaveText('Partout.');
  await expect(admin.locator('.save')).toHaveText('Brouillon enregistré');
  expect(problems).toEqual([]);
});

test('tableau et accordéon reliés à une collection', async ({ admin, ready, problems, browser }) => {
  const api = async (method: 'post' | 'put', path: string, data: object) => {
    const res = await admin.request[method](`${ready.url}/api/${path}`, { data });
    expect(res.ok(), await res.text()).toBe(true);
    return res.json();
  };
  const type = await api('post', 'contentTypes', { _id: 'meubles', name: 'Meubles', fields: [{ key: 'nom', label: 'Nom', type: 'text' }, { key: 'matiere', label: 'Matière', type: 'text' }] });
  for (let n = 1; n <= 7; n++) await api('post', 'entries', { typeId: type._id, values: { nom: `Meuble ${n}`, matiere: n > 5 ? 'Métal' : 'Bois' }, status: 'published' });
  const page = await api('post', 'pages', { title: 'Catalogue' });
  await admin.goto(`${ready.url}/admin/pages/${page._id}`);
  const canvas = admin.frameLocator('iframe[title="Aperçu du site"]');
  await admin.locator('[data-type="table"]').click();
  await admin.getByLabel('Lignes par page').fill('5');
  await admin.getByRole('tab', { name: 'Données' }).click();
  await admin.getByLabel('Source').selectOption(`collection:${type._id}`);
  await admin.getByLabel('Champ', { exact: true }).selectOption('nom');
  await admin.getByLabel('Champ', { exact: true }).nth(1).selectOption('matiere');
  await admin.getByText('Filtre pour les visiteurs').nth(1).click();
  await expect(canvas.getByRole('columnheader', { name: 'Matière' })).toBeVisible();
  await admin.locator('[data-type="accordion"]').click();
  await admin.getByRole('tab', { name: 'Données' }).click();
  await admin.getByLabel('Source').selectOption(`collection:${type._id}`);
  await admin.getByLabel('Question', { exact: true }).selectOption('nom');
  await expect(canvas.locator('summary')).toHaveCount(7);
  await expect(admin.locator('.save')).toHaveText('Brouillon enregistré');
  await admin.getByRole('button', { name: 'Publier' }).click();
  await expect.poll(async () => (await (await fetch(`${ready.url}/${page.slug}`)).text()).includes('ol-datatable')).toBe(true);

  const ctx = await browser.newContext();
  const visitor = await ctx.newPage();
  await visitor.goto(`${ready.url}/${page.slug}`);
  const rows = visitor.locator('.ol-datatable tbody tr:visible');
  await expect(visitor.locator('.ol-table-count')).toHaveText('7 résultats');
  await expect(rows).toHaveCount(5);
  await visitor.getByRole('button', { name: 'Suivant' }).click();
  await expect(rows).toHaveCount(2);
  await visitor.getByRole('button', { name: 'Précédent' }).click();
  // Tri : croissant, décroissant, puis ordre d'origine, sur toutes les pages.
  const names = visitor.locator('.ol-datatable tbody tr:visible td:first-child');
  const header = visitor.getByRole('columnheader', { name: 'Nom' });
  const initial = await names.allTextContents();
  await header.getByRole('button').click();
  await expect(header).toHaveAttribute('aria-sort', 'ascending');
  await expect(names.first()).toHaveText('Meuble 1');
  await header.getByRole('button').click();
  await expect(header).toHaveAttribute('aria-sort', 'descending');
  await expect(names.first()).toHaveText('Meuble 7');
  await header.getByRole('button').click();
  await expect(header).not.toHaveAttribute('aria-sort');
  await expect(names).toHaveText(initial);
  await visitor.getByLabel('Matière').selectOption('Métal');
  await expect(rows).toHaveCount(2);
  await visitor.getByLabel('Matière').selectOption('');
  await visitor.getByLabel('Rechercher').fill('metal');
  await expect(rows).toHaveCount(2);
  await ctx.close();
  expect(problems).toEqual([]);
});
