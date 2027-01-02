import { expect, test } from './fixtures';

test('recherche, lien vers la page en ligne et retraits confirmés', async ({ admin, ready }) => {
  await admin.goto(`${ready.url}/admin/pages`);
  const search = admin.getByLabel('Rechercher une page');
  await search.fill('zzz');
  await expect(admin.getByText('Aucun résultat.')).toBeVisible();
  await search.fill('CONTÁCT');
  const row = admin.getByRole('row', { name: /Contact/ });
  await row.getByRole('link', { name: 'Modifier' }).click();

  // La page en ligne s'ouvre depuis l'éditeur, et son retrait se confirme.
  const view = admin.getByRole('link', { name: 'Voir la page' });
  await expect(view).toHaveAttribute('href', '/contact');
  await admin.getByLabel('Autres actions').click();
  await admin.getByRole('button', { name: 'Retirer du site' }).click();
  await admin.getByRole('dialog').getByRole('button', { name: 'Annuler' }).click();
  await expect(view).toBeVisible();
  await admin.getByLabel('Autres actions').click();
  await admin.getByRole('button', { name: 'Retirer du site' }).click();
  await admin.getByRole('dialog').getByRole('button', { name: 'Retirer', exact: true }).click();
  await expect(view).toBeHidden();

  // Un article publié ne repasse pas en brouillon sans confirmation.
  expect((await admin.request.post(`${ready.url}/api/posts`, { data: { title: 'Fête d’été', slug: 'fete', status: 'published' } })).ok()).toBe(true);
  await admin.goto(`${ready.url}/admin/articles`);
  await admin.getByLabel('Rechercher un article').fill('fete');
  await admin.getByRole('row', { name: /Fête d’été/ }).getByRole('link', { name: 'Modifier' }).click();
  await admin.getByRole('button', { name: 'Repasser en brouillon' }).click();
  await admin.getByRole('dialog').getByRole('button', { name: 'Annuler' }).click();
  await expect(admin.getByRole('button', { name: 'Mettre à jour' })).toBeVisible();
  await admin.getByRole('button', { name: 'Repasser en brouillon' }).click();
  await admin.getByRole('dialog').getByRole('button', { name: 'Retirer du site' }).click();
  await expect(admin.getByRole('button', { name: 'Publier' })).toBeVisible();
});

test('éditeur : réglages simples, puis ajout entre deux sections', async ({ admin, ready }) => {
  await admin.goto(`${ready.url}/admin/pages/page-services`);
  // La fixture ouvre les réglages avancés; une personne débutante les trouve fermés.
  const advanced = admin.getByLabel('Réglages avancés');
  await advanced.uncheck();
  const canvas = admin.frameLocator('iframe[title="Aperçu du site"]');
  await admin.getByRole('tab', { name: 'Blocs' }).click();
  const sections = canvas.locator('[data-section]');
  const count = await sections.count();

  await sections.last().getByRole('button', { name: '+ Ajouter ici' }).click();
  await sections.last().getByRole('button', { name: 'Paragraphe' }).click();
  await expect(sections).toHaveCount(count + 1);
  await expect(admin.getByRole('tab', { name: 'CSS' })).toHaveCount(0);
  await expect(admin.getByRole('tab', { name: 'Disposition' })).toHaveCount(0);

  await admin.getByRole('tab', { name: 'Style' }).click();
  await admin.getByLabel('Taille du texte').selectOption({ label: 'Grand' });
  const block = sections.last().locator('[data-block]');
  await expect(block).toHaveCSS('font-size', '21.25px');
  await admin.getByLabel('Espace intérieur').selectOption({ label: 'Moyen' });
  await expect(block).toHaveCSS('padding-top', '24px');

  await advanced.check();
  await expect(admin.getByRole('tab', { name: 'CSS' })).toBeVisible();
  await expect(admin.locator('.save')).toHaveText('Brouillon enregistré');
});

test('nouvelle page : on propose de l’ajouter au menu', async ({ admin, ready }) => {
  const created = await admin.request.post(`${ready.url}/api/pages`, { data: { title: 'Nos horaires', slug: 'horaires' } });
  expect(created.ok(), await created.text()).toBe(true);
  const { _id } = (await created.json()) as { _id: string };
  await admin.goto(`${ready.url}/admin/pages/${_id}`);
  await admin.getByRole('button', { name: 'Publier', exact: true }).click();
  const offer = admin.getByRole('region', { name: 'Ajouter au menu' });
  await expect(offer).toContainText('aucun menu');
  await admin.screenshot({ path: 'test-results/debutant-menu.png' });
  await offer.getByRole('button', { name: /^Ajouter au menu/ }).click();
  await expect(offer).toBeHidden();
  expect(await (await admin.request.get(`${ready.url}/`)).text()).toContain('href="/horaires"');
});

test('réglages en onglets et langue choisie dans une liste', async ({ admin, ready }) => {
  await admin.goto(`${ready.url}/admin/reglages`);
  const save = admin.getByRole('button', { name: 'Enregistrer', exact: true }).first();
  await expect(save).toBeDisabled();
  await admin.getByLabel('Langue du site').selectOption('fr-CA');
  await admin.getByRole('tab', { name: 'Visiteurs et membres' }).click();
  await expect(admin.getByLabel('Mesurer la fréquentation')).toBeVisible();
  await expect(admin.getByLabel('Nom du site')).toBeHidden();
  // Le changement fait dans un autre onglet est gardé.
  await save.click();
  await expect(admin.getByText('Réglages enregistrés')).toBeVisible();
  await admin.reload();
  await expect(admin.getByRole('tab', { name: 'Visiteurs et membres' })).toHaveAttribute('aria-selected', 'true');
  await admin.getByRole('tab', { name: 'Général' }).click();
  await expect(admin.getByLabel('Langue du site')).toHaveValue('fr-CA');
  await admin.screenshot({ path: 'test-results/debutant-reglages.png' });
});

test('mot de passe oublié sans envoi de courriels : les autres moyens sont expliqués', async ({ browser, ready }) => {
  const page = await browser.newPage();
  await page.goto(`${ready.url}/admin/`);
  await page.getByRole('button', { name: 'Mot de passe oublié?' }).click();
  await expect(page.getByText('npm run reset-password')).toBeVisible();
  await page.screenshot({ path: 'test-results/debutant-oubli.png' });
  await page.getByRole('button', { name: 'Retour à la connexion' }).click();
  await expect(page.getByRole('button', { name: 'Se connecter' })).toBeVisible();
  await page.close();
});

test('éditeur sur téléphone : un panneau à la fois', async ({ admin, ready }) => {
  await admin.setViewportSize({ width: 375, height: 740 });
  await admin.goto(`${ready.url}/admin/pages/page-contact`);
  const canvas = admin.frameLocator('iframe[title="Aperçu du site"]');
  const blocks = canvas.locator('[data-block]');
  await expect(blocks.first()).toBeVisible();
  const count = await blocks.count();
  await expect(admin.locator('.palette')).toBeHidden();
  await expect(admin.locator('.inspector')).toBeHidden();
  await admin.screenshot({ path: 'test-results/debutant-tel-page.png' });

  const panels = admin.getByRole('navigation', { name: 'Panneaux de l’éditeur' });
  await panels.getByRole('button', { name: 'Ajouter' }).click();
  await admin.screenshot({ path: 'test-results/debutant-tel-blocs.png' });
  await admin.locator('.palette-item[data-type="paragraph"]').click();
  await expect(blocks).toHaveCount(count + 1);
  await expect(admin.locator('.palette')).toBeHidden();
  await panels.getByRole('button', { name: 'Modifier' }).click();
  await expect(admin.locator('.inspector')).toBeVisible();
  await admin.screenshot({ path: 'test-results/debutant-tel-reglages.png' });
  // Rien ne dépasse en largeur.
  expect(await admin.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await expect(admin.getByRole('button', { name: 'Publier', exact: true })).toBeInViewport();
});
