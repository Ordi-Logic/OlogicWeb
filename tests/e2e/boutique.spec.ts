import { expect, PASSWORD, test } from './fixtures';

// Serveur à part : la commande a sa propre limite de débit.
test.use({ isolate: 'boutique' });

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhWpiGQAAAABJRU5ErkJggg==', 'base64');

test('boutique : produit personnalisé, commande payée hors ligne', async ({ admin, ready, browser, problems }) => {
  await admin.goto(`${ready.url}/admin/boutique/reglages`);
  await admin.getByRole('tab', { name: 'Livraison' }).click();
  await admin.getByRole('button', { name: 'Ramassage' }).click();
  await admin.getByRole('button', { name: 'Livraison', exact: true }).click();
  await admin.getByRole('tabpanel', { name: 'Livraison' }).getByLabel('Frais').last().fill('10');
  await admin.getByRole('tab', { name: 'Paiements' }).click();
  await admin.getByRole('button', { name: 'Ajouter un mode' }).click();
  await admin.getByLabel('Instructions').fill('Virement à boutique@test.ca');
  await admin.getByRole('tab', { name: 'Taxes' }).click();
  await admin.getByRole('button', { name: 'TPS et TVQ (Québec)' }).click();
  await admin.getByRole('tab', { name: 'Facturation' }).click();
  await admin.getByLabel('Nom de l’entreprise').fill('Atelier Zoé');
  await admin.getByLabel('Adresse postale').fill('12, rue des Érables\nQuébec (Québec) G1G 1G1');
  await admin.getByRole('button', { name: 'Enregistrer' }).last().click();
  await expect(admin.getByText('Réglages enregistrés')).toBeVisible();

  await admin.goto(`${ready.url}/admin/boutique/produits`);
  await expect(admin.getByRole('heading', { name: 'Mise en route de la boutique' })).toBeVisible();
  await admin.getByRole('button', { name: 'Nouveau produit' }).click();
  await admin.getByLabel('Nom', { exact: true }).fill('Planche gravée');
  await admin.getByLabel('Adresse', { exact: true }).fill('planche-gravee');
  await admin.getByLabel('Prix').fill('20,00');
  await admin.getByLabel('Coûtant').fill('8,00');
  const section = (name: string) => admin.locator('summary').filter({ hasText: name }).click();
  await section('Images');
  await admin.getByRole('button', { name: 'Ajouter une image' }).click();
  await admin.getByRole('button', { name: 'Choisir une image' }).click();
  await admin.getByRole('dialog').getByRole('button', { name: 'atelier (exemple)' }).click();
  await section('Personnalisation');
  await admin.getByRole('button', { name: 'Texte court' }).click();
  await admin.getByRole('group', { name: 'Texte court' }).getByLabel('Libellé').fill('Texte à graver');
  await section('Fichiers demandés');
  await admin.getByRole('button', { name: 'Demander un fichier' }).click();
  await admin.getByRole('group', { name: 'Votre fichier' }).getByLabel('Libellé').fill('Logo');
  await admin.getByRole('checkbox', { name: /Suivre la remise/ }).or(admin.getByRole('switch', { name: /Suivre la remise/ })).click();
  await admin.getByLabel('Statut').selectOption('published');
  await admin.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(admin.getByText('Produit enregistré')).toBeVisible();

  // Masquée au tableau de bord, la liste reste dans « Produits ».
  await admin.goto(`${ready.url}/admin/`);
  const setup = admin.getByRole('heading', { name: 'Mise en route de la boutique' });
  await setup.locator('..').getByRole('button', { name: 'Masquer cette liste' }).click();
  await expect(setup).toHaveCount(0);
  await admin.goto(`${ready.url}/admin/boutique/produits`);
  await expect(setup).toBeVisible();
  await admin.screenshot({ path: process.env.PRODUCT_SHOT || 'test-results/produit.png', fullPage: true });

  const context = await browser.newContext({ locale: 'fr-CA' });
  const visitor = await context.newPage();
  await visitor.goto(`${ready.url}/boutique`);
  await visitor.getByRole('link', { name: /Planche gravée/ }).click();
  await visitor.getByLabel('Texte à graver').fill('Chez Zoé');
  await visitor.getByLabel('Logo').setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: PNG });
  await visitor.getByRole('button', { name: 'Ajouter au panier' }).click();
  await expect(visitor.getByText('Texte à graver : Chez Zoé')).toBeVisible();
  await expect(visitor.getByText('Fichier : logo.png')).toBeVisible();

  // Le total suit le mode de livraison coché.
  const total = visitor.getByRole('row', { name: /^Total/ });
  await expect(total).toHaveCount(1);
  await expect(total).toContainText('23,00');
  await visitor.getByRole('radio', { name: /Poste/ }).check();
  await expect(total).toContainText('34,49');
  await visitor.getByRole('radio', { name: /Ramassage/ }).check();
  await expect(total).toContainText('23,00');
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
  await admin.getByLabel('Rechercher : nom, courriel ou n°').fill('personne');
  await expect(admin.getByText('Aucune commande trouvée.')).toBeVisible();
  await admin.getByLabel('Rechercher : nom, courriel ou n°').fill('zoe 1001');
  await admin.getByRole('link', { name: 'Commande n° 1001' }).click();
  await expect(admin.getByRole('link', { name: 'logo.png' })).toBeVisible();
  await admin.getByRole('button', { name: 'Marquer payée' }).click();
  await expect(admin.getByText('Commande mise à jour')).toBeVisible();

  const invoice = admin.waitForEvent('download');
  await admin.getByRole('button', { name: 'Facture (PDF)' }).click();
  await (await invoice).saveAs(process.env.INVOICE_PDF || 'test-results/facture.pdf');
  await admin.goto(`${ready.url}/admin/boutique/rapports`);
  await admin.getByLabel('Produit').selectOption({ label: 'Planche gravée' });
  await expect(admin.getByTitle('Aperçu du rapport').or(admin.getByText('Ce navigateur n’affiche pas les PDF'))).toBeVisible();
  await admin.screenshot({ path: process.env.REPORT_SHOT || 'test-results/rapports.png', fullPage: true });
  const report = admin.waitForEvent('download');
  await admin.getByRole('button', { name: 'Exporter (PDF)' }).click();
  await (await report).saveAs(process.env.REPORT_PDF || 'test-results/rapport.pdf');

  await visitor.goto(orderUrl);
  await expect(visitor.getByText('Payée', { exact: true })).toBeVisible();
  await expect(visitor.getByRole('img', { name: 'Code QR de la commande' })).toBeVisible();
  await context.close();

  // Le bénévole, sur son téléphone : il ne voit que la remise.
  const created = await admin.request.post(`${ready.url}/api/users`, { data: { name: 'Porte', email: 'porte@test.ca', password: PASSWORD, roles: ['remise'] } });
  expect(created.ok(), await created.text()).toBe(true);
  const phone = await browser.newContext({ locale: 'fr-CA', viewport: { width: 375, height: 700 } });
  const door = await phone.newPage();
  door.on('pageerror', (e) => problems.push(e.message));
  expect((await door.request.post(`${ready.url}/api/auth/login`, { data: { email: 'porte@test.ca', password: PASSWORD } })).ok()).toBe(true);
  await door.goto(`${ready.url}/admin/`);
  await expect(door).toHaveURL(/\/admin\/porte$/);
  await door.getByLabel('Rechercher').fill('zoe');
  await door.getByRole('button', { name: 'Remettre 1' }).click();
  await expect(door.getByText('Remis 1 sur 1')).toBeVisible();
  await expect(door.getByText('1 sur 1 remis')).toBeVisible();
  expect(await door.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await door.screenshot({ path: process.env.DOOR_SHOT || 'test-results/porte.png', fullPage: true });
  await phone.close();
  expect(problems).toEqual([]);
});

test('don : montants choisis dans l’administration, puis au panier', async ({ admin, ready, problems }) => {
  await admin.goto(`${ready.url}/admin/boutique/produits`);
  await admin.getByRole('button', { name: 'Nouveau produit' }).click();
  await admin.getByLabel('Nom', { exact: true }).fill('Soutenir le club');
  await admin.getByLabel('Adresse', { exact: true }).fill('soutenir');
  await admin.getByLabel('Type').selectOption('don');
  await expect(admin.getByLabel('Prix')).toHaveCount(0);
  await admin.getByRole('button', { name: 'Ajouter un montant' }).click();
  await admin.getByLabel('Montant proposé 1').fill('25');
  await admin.getByLabel('Montant minimum').fill('5');
  await admin.getByLabel('Statut').selectOption('published');
  await admin.screenshot({ path: 'test-results/don-fiche.png', fullPage: true });
  await admin.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(admin.getByText('Produit enregistré')).toBeVisible();

  await admin.goto(`${ready.url}/boutique/produit/soutenir`);
  await admin.getByLabel('Autre montant').fill('12.50');
  await admin.screenshot({ path: 'test-results/don-public.png', fullPage: true });
  await admin.getByRole('button', { name: 'Faire un don' }).click();
  await expect(admin.getByText('12,50 $').first()).toBeVisible();
  await expect(admin.getByLabel('Quantité')).toHaveCount(0);
  expect(problems).toEqual([]);
});
