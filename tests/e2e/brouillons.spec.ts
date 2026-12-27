import { expect, PASSWORD, test } from './fixtures';

test.use({ isolate: 'brouillons' });

test('avertit avant de quitter et enregistre avec Ctrl+S', async ({ admin, ready }) => {
  await admin.goto(`${ready.url}/admin/articles/nouveau`);
  await admin.getByLabel('Titre', { exact: true }).fill('Brouillon à garder');

  await admin.getByRole('link', { name: 'Médias' }).click();
  await expect(admin.getByRole('dialog', { name: 'Quitter sans enregistrer?' })).toBeVisible();
  await admin.getByRole('dialog').getByRole('button', { name: 'Annuler', exact: true }).click();
  await expect(admin.getByLabel('Titre', { exact: true })).toHaveValue('Brouillon à garder');

  await admin.keyboard.press('Control+s');
  await expect(admin.getByText('Brouillon enregistré')).toBeVisible();
  await expect(admin).toHaveURL(/articles\/x/);

  // Enregistré : plus aucun avertissement.
  await admin.getByRole('link', { name: 'Médias' }).click();
  await expect(admin).toHaveURL(/medias/);
});

test('signale un conflit et permet de recharger ou d’écraser', async ({ admin, ready }) => {
  const menu = await (await admin.request.post(`${ready.url}/api/menus`, { data: { name: 'Partagé' } })).json();
  await admin.goto(`${ready.url}/admin/menus/${menu._id}`);
  const name = admin.getByLabel('Nom du menu');
  const other = async (value: string) => {
    const now = await (await admin.request.get(`${ready.url}/api/menus/${menu._id}`)).json();
    await admin.request.put(`${ready.url}/api/menus/${menu._id}`, { data: { ...now, name: value } });
  };

  await name.fill('Ma version');
  await other('Version du collègue');
  await admin.getByRole('button', { name: 'Enregistrer' }).click();
  await admin.getByRole('button', { name: 'Recharger' }).click();
  await expect(name).toHaveValue('Version du collègue');

  await name.fill('Ma version');
  await other('Encore le collègue');
  await admin.getByRole('button', { name: 'Enregistrer' }).click();
  await admin.getByRole('button', { name: 'Écraser' }).click();
  await expect(admin.getByText('Menu enregistré')).toBeVisible();
  expect((await (await admin.request.get(`${ready.url}/api/menus/${menu._id}`)).json()).name).toBe('Ma version');

  // Un second enregistrement ne doit pas signaler de faux conflit.
  await name.fill('Dernière');
  await admin.keyboard.press('Control+s');
  await expect.poll(async () => (await (await admin.request.get(`${ready.url}/api/menus/${menu._id}`)).json()).name).toBe('Dernière');
});

test('une session expirée ne fait pas perdre la saisie', async ({ admin, ready }) => {
  await admin.goto(`${ready.url}/admin/articles/nouveau`);
  await admin.getByLabel('Titre', { exact: true }).fill('Pendant la pause');
  await admin.context().clearCookies();
  await admin.keyboard.press('Control+s');

  const dialog = admin.getByRole('dialog', { name: 'Session expirée' });
  await dialog.getByLabel('Courriel').fill('admin@test.ca');
  await dialog.getByLabel('Mot de passe').fill(PASSWORD);
  await dialog.getByRole('button', { name: 'Se connecter' }).click();
  await expect(dialog).toBeHidden();
  await expect(admin.getByLabel('Titre', { exact: true })).toHaveValue('Pendant la pause');
  await admin.getByRole('button', { name: 'Enregistrer le brouillon' }).click();
  await expect(admin).toHaveURL(/articles\/x/);
});

test('une fenêtre de saisie demande confirmation avant de se fermer', async ({ admin, ready }) => {
  await admin.goto(`${ready.url}/admin/collections`);
  await admin.getByRole('button', { name: 'Nouvelle collection' }).click();
  await admin.getByLabel('Nom de la collection').fill('Essai');
  await admin.keyboard.press('Escape');
  await expect(admin.getByRole('dialog', { name: 'Quitter sans enregistrer?' })).toBeVisible();
  await admin.getByRole('button', { name: 'Quitter' }).click();
  await expect(admin.getByLabel('Nom de la collection')).toBeHidden();
});
