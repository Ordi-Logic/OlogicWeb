import { base32Decode, currentStep, hotp } from '../../apps/server/src/auth/totp';
import { expect, PASSWORD, test } from './fixtures';

test('double authentification, puis connexion avec un code', async ({ admin, ready, browser }) => {
  // Un compte à part : activer la double authentification du compte commun bloquerait les autres tests.
  const email = `totp-${Date.now()}@test.ca`;
  const created = await admin.request.post(`${ready.url}/api/users`, { data: { name: 'Totp', email, password: PASSWORD, roles: ['web'] } });
  expect(created.ok(), await created.text()).toBe(true);

  const context = await browser.newContext();
  const page = await context.newPage();
  const login = async () => {
    await page.getByLabel('Courriel').fill(email);
    await page.getByLabel('Mot de passe').fill(PASSWORD);
    await page.getByRole('button', { name: 'Se connecter' }).click();
  };
  await page.goto(`${ready.url}/admin/compte`);
  await login();

  await page.getByLabel('Votre mot de passe').fill(PASSWORD);
  await page.getByRole('button', { name: 'Activer' }).click();
  await expect(page.getByRole('img', { name: 'Code QR de la double authentification' })).toBeVisible();
  const secret = (await page.locator('code.secret').textContent())!;
  const code = (offset: number) => hotp(base32Decode(secret), currentStep() + offset);
  await page.getByLabel('Code de vérification').fill(code(-1));
  await page.getByRole('button', { name: 'Confirmer' }).click();
  await expect(page.locator('.recovery-codes li')).toHaveCount(8);

  await page.getByRole('button', { name: 'Se déconnecter' }).click();
  await login();
  await page.getByLabel('Code de vérification').fill(code(0));
  await page.getByRole('button', { name: 'Se connecter' }).click();
  await expect(page.getByRole('heading', { name: 'Double authentification' })).toBeVisible();
  await context.close();
});

test('avis par courriel et copie complète dans l’administration', async ({ admin, ready }) => {
  await admin.goto(`${ready.url}/admin/formulaires`);
  await admin.getByRole('link', { name: 'Contact' }).first().click();
  await expect(admin.getByLabel('Avertir par courriel')).toBeVisible();
  await expect(admin.getByText("L'envoi de courriels n'est pas configuré")).toBeVisible();
  await admin.getByLabel('Avertir par courriel').fill('equipe@test.ca');
  await admin.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(admin.getByText('Formulaire enregistré')).toBeVisible();

  await admin.goto(`${ready.url}/admin/transfert`);
  await expect(admin.getByText('Désactivée. Indiquez BACKUP_DIR')).toBeVisible();
});

test('invitation avec un mot de passe temporaire à remplacer', async ({ admin, ready, browser }) => {
  const email = `invite-${Date.now()}@test.ca`;
  await admin.goto(`${ready.url}/admin/utilisateurs`);
  await admin.getByRole('button', { name: 'Nouvel utilisateur' }).click();
  await admin.getByLabel('Nom').fill('Invitée');
  await admin.getByLabel('Courriel').fill(email);
  await admin.getByRole('button', { name: 'Enregistrer' }).click();
  // Le serveur de test n'envoie pas de courriels : le mot de passe s'affiche.
  const temporary = (await admin.getByRole('dialog').locator('code.secret').textContent())!;
  await admin.getByRole('button', { name: 'Fermer' }).last().click();
  await expect(admin.getByRole('row', { name: new RegExp(email) }).getByText('Invitation en attente')).toBeVisible();

  const context = await browser.newContext();
  const page = await context.newPage();
  const login = async (password: string) => {
    await page.getByLabel('Courriel').fill(email);
    await page.getByLabel('Mot de passe').fill(password);
    await page.getByRole('button', { name: 'Se connecter' }).click();
  };
  await page.goto(`${ready.url}/admin/compte`);
  await login(temporary);
  await page.getByLabel('Nouveau mot de passe').fill('mon-mot-de-passe');
  await page.getByLabel('Répéter le mot de passe').fill('mon-mot-de-passe');
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await page.getByRole('link', { name: 'Se connecter' }).click();
  await login('mon-mot-de-passe');
  await expect(page.getByRole('button', { name: 'Se déconnecter' })).toBeVisible();
  await context.close();
});
