import { expect, PASSWORD, test } from './fixtures';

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
  await admin.getByLabel("Niveau d'accès").selectOption('lecture');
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
  await admin.goto(`${ready.url}/admin/themes`);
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
