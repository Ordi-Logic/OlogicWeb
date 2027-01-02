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
