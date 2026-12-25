import { expect, test } from './fixtures';

test('collection, entrée et bloc relié', async ({ admin, ready }) => {
  await admin.goto(`${ready.url}/admin/collections`);
  await admin.getByRole('button', { name: 'Nouvelle collection' }).click();
  await admin.getByLabel('Nom de la collection').fill('Produits');
  await admin.getByRole('button', { name: 'Enregistrer' }).click();
  await admin.getByRole('link', { name: 'Produits' }).click();
  await admin.getByRole('button', { name: 'Ajouter une entrée' }).click();
  await admin.getByLabel('Nom *').fill('Chaise en frêne');
  await admin.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(admin.getByRole('cell', { name: 'Chaise en frêne' })).toBeVisible();

  await admin.goto(`${ready.url}/admin/pages/page-services`);
  await admin.locator('[data-type="datalist"]').click();
  await admin.getByRole('tab', { name: 'Données' }).click();
  await admin.getByLabel('Source').selectOption({ label: 'Collection : Produits' });
  await admin.getByLabel('Titre', { exact: true }).selectOption({ label: 'Nom' });
  await expect(admin.frameLocator('iframe').getByText('Chaise en frêne')).toBeVisible();
  await expect(admin.locator('.save')).toHaveText('Brouillon enregistré');
});

test('image, menu, article et formulaire', async ({ admin, ready }) => {
  await admin.goto(`${ready.url}/admin/medias`);
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  await admin.locator('input[type=file]').setInputFiles({ name: 'photo.png', mimeType: 'image/png', buffer: png });
  await expect(admin.getByText('Image ajoutée')).toBeVisible();

  await admin.goto(`${ready.url}/admin/articles/nouveau`);
  await admin.getByLabel('Titre', { exact: true }).fill('Premier billet');
  await admin.getByRole('textbox', { name: "Texte de l'article" }).fill('Contenu du billet');
  await admin.getByRole('button', { name: 'Choisir une image' }).click();
  await admin.getByRole('button', { name: 'photo.png' }).click();
  await admin.getByRole('button', { name: 'Publier' }).click();
  await expect(admin).toHaveURL(/articles\/x/);
  const post = await (await admin.request.get(`${ready.url}/articles/premier-billet`)).text();
  expect(post).toContain('Contenu du billet');
  expect(post).toContain('/media/');

  await admin.goto(`${ready.url}/admin/menus`);
  await admin.getByRole('button', { name: 'Ajouter un élément' }).click();
  await admin.getByLabel('Libellé').last().fill('Externe');
  await admin.getByLabel('Adresse').last().fill('https://exemple.com');
  await admin.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(admin.getByText('Menu enregistré')).toBeVisible();
  expect(await (await admin.request.get(ready.url)).text()).toContain('https://exemple.com');

  await admin.goto(`${ready.url}/admin/formulaires/form-contact`);
  await admin.getByRole('button', { name: 'Téléphone' }).click();
  await admin.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(admin.getByText('Formulaire enregistré')).toBeVisible();
  expect(await (await admin.request.get(`${ready.url}/contact`)).text()).toContain('name="telephone"');
});
