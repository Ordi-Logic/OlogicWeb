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

  // Glisser-déposer : l'image est ajoutée, le fichier non accepté est signalé.
  const data = await admin.evaluateHandle((base64) => {
    const transfer = new DataTransfer();
    transfer.items.add(new File([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], 'deposee.png', { type: 'image/png' }));
    transfer.items.add(new File(['texte'], 'notes.txt', { type: 'text/plain' }));
    return transfer;
  }, png.toString('base64'));
  const zone = admin.locator('.drop-zone');
  await zone.dispatchEvent('dragover', { dataTransfer: data });
  await expect(zone).toContainText('Relâchez');
  await zone.dispatchEvent('drop', { dataTransfer: data });
  await expect(admin.getByText(/Fichiers ignorés.*notes\.txt/)).toBeVisible();
  await expect(admin.getByText('deposee.png')).toBeVisible();

  await admin.goto(`${ready.url}/admin/articles/nouveau`);
  await admin.getByLabel('Titre', { exact: true }).fill('Premier billet');
  await admin.getByRole('group', { name: 'Ajouter un bloc' }).getByRole('button', { name: 'Paragraphe' }).click();
  await admin.getByRole('textbox', { name: 'Texte', exact: true }).fill('Contenu du billet');
  await admin.getByRole('button', { name: 'Choisir une image' }).click();
  await admin.getByRole('button', { name: 'photo.png' }).click();
  await admin.getByRole('button', { name: 'Publier' }).click();
  await expect(admin).toHaveURL(/articles\/x/);
  const post = await (await admin.request.get(`${ready.url}/articles/premier-billet`)).text();
  expect(post).toContain('Contenu du billet');
  expect(post).toContain('/media/');

  await admin.goto(`${ready.url}/admin/menus`);
  await admin.getByRole('link', { name: 'Menu principal' }).click();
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

test('corbeille : supprimer puis restaurer un article', async ({ admin, ready }) => {
  await admin.request.post(`${ready.url}/api/posts`, { data: { title: 'À jeter', slug: 'a-jeter', status: 'published' } });
  await admin.goto(`${ready.url}/admin/articles`);
  await admin.getByRole('button', { name: 'Supprimer À jeter' }).click();
  await admin.getByRole('button', { name: 'Supprimer', exact: true }).click();
  await expect(admin.getByRole('link', { name: 'À jeter' })).toBeHidden();
  await admin.getByRole('link', { name: 'Corbeille' }).click();
  await admin.getByRole('button', { name: 'Restaurer À jeter' }).click();
  await expect(admin.getByText('La corbeille est vide.')).toBeVisible();
  await admin.getByRole('link', { name: 'Articles', exact: true }).click();
  await expect(admin.getByRole('link', { name: 'À jeter' })).toBeVisible();
});
