import { expect, test } from './fixtures';

// Serveur à part : la commande a sa propre limite de débit.
test.use({ isolate: 'boutique' });

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhWpiGQAAAABJRU5ErkJggg==', 'base64');

test('boutique : produit personnalisé, commande payée hors ligne', async ({ admin, ready, browser, problems }) => {
  await admin.goto(`${ready.url}/admin/boutique/reglages`);
  await admin.getByRole('button', { name: 'Ramassage' }).click();
  await admin.getByRole('button', { name: 'Ajouter un mode' }).click();
  await admin.getByLabel('Instructions').fill('Virement à boutique@test.ca');
  await admin.getByRole('button', { name: 'TPS et TVQ (Québec)' }).click();
  await admin.getByRole('button', { name: 'Enregistrer' }).last().click();
  await expect(admin.getByText('Réglages enregistrés')).toBeVisible();

  await admin.goto(`${ready.url}/admin/boutique/produits`);
  await admin.getByRole('button', { name: 'Nouveau produit' }).click();
  await admin.getByLabel('Nom', { exact: true }).fill('Planche gravée');
  await admin.getByLabel('Adresse', { exact: true }).fill('planche-gravee');
  await admin.getByLabel('Prix').fill('20,00');
  await admin.getByRole('button', { name: 'Ajouter une image' }).click();
  await admin.getByRole('button', { name: 'Choisir une image' }).click();
  await admin.getByRole('dialog').getByRole('button', { name: 'atelier (exemple)' }).click();
  await admin.getByRole('button', { name: 'Texte court' }).click();
  await admin.getByRole('group', { name: 'Texte court' }).getByLabel('Libellé').fill('Texte à graver');
  await admin.getByRole('button', { name: 'Demander un fichier' }).click();
  await admin.getByRole('group', { name: 'Votre fichier' }).getByLabel('Libellé').fill('Logo');
  await admin.getByLabel('Statut').selectOption('published');
  await admin.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(admin.getByText('Produit enregistré')).toBeVisible();

  const context = await browser.newContext({ locale: 'fr-CA' });
  const visitor = await context.newPage();
  await visitor.goto(`${ready.url}/boutique`);
  await visitor.getByRole('link', { name: /Planche gravée/ }).click();
  await visitor.getByLabel('Texte à graver').fill('Chez Zoé');
  await visitor.getByLabel('Logo').setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: PNG });
  await visitor.getByRole('button', { name: 'Ajouter au panier' }).click();
  await expect(visitor.getByText('Texte à graver : Chez Zoé')).toBeVisible();
  await expect(visitor.getByText('Fichier : logo.png')).toBeVisible();

  await visitor.getByLabel('Nom').fill('Zoé');
  await visitor.getByLabel('Courriel').fill('zoe@test.ca');
  await visitor.getByRole('button', { name: 'Passer la commande' }).click();
  await expect(visitor.getByRole('heading', { name: 'Commande n° 1001' })).toBeVisible();
  await expect(visitor.getByText('En attente de paiement')).toBeVisible();
  await expect(visitor.getByText('Virement à boutique@test.ca')).toBeVisible();
  // 20,00 $ + TPS 1,00 $ + TVQ 2,00 $
  await expect(visitor.getByRole('row', { name: /Total.*23,00/ }).last()).toBeVisible();
  const orderUrl = visitor.url();

  await admin.goto(`${ready.url}/admin/boutique/commandes`);
  await admin.getByRole('link', { name: 'Commande n° 1001' }).click();
  await expect(admin.getByRole('link', { name: 'logo.png' })).toBeVisible();
  await admin.getByRole('button', { name: 'Marquer payée' }).click();
  await expect(admin.getByText('Commande mise à jour')).toBeVisible();

  await visitor.goto(orderUrl);
  await expect(visitor.getByText('Payée', { exact: true })).toBeVisible();
  await context.close();
  expect(problems).toEqual([]);
});
