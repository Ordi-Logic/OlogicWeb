import { expect, test } from './fixtures';

// Serveur à part : la connexion de ce test ne compte pas dans la limite de 10 par minute des autres fichiers.
test.use({ isolate: 'themes' });

test('réglages des composants d’un thème : aperçu puis site public', async ({ admin, ready, problems }) => {
  await admin.request.post(`${ready.url}/api/theme-library/theme-blog`, { data: {} });
  const { name, tokens } = await (await admin.request.get(`${ready.url}/api/themes/theme-blog`)).json();
  // Le CSS du site redéfinit des composants : les réglages choisis doivent l'emporter.
  const css = '.ol-form .ol-field input { border-radius: 3px; border: 1px solid red; } .ol-form .ol-button { text-transform: none; }';
  const copy = await (await admin.request.post(`${ready.url}/api/themes`, { data: { name: `${name} essai`, tokens, css } })).json();
  await admin.goto(`${ready.url}/admin/themes/${copy._id}`);
  await admin.getByRole('tab', { name: 'Composants' }).click();
  const preview = admin.frameLocator('iframe');
  const field = preview.locator('.ol-form input[name=nom]');
  await expect(field).toHaveCSS('border-radius', '3px');
  await admin.getByLabel('Arrondi des champs').selectOption({ label: 'Pilule' });
  await expect(field).toHaveCSS('border-radius', '999px');
  await admin.getByLabel('Bordure', { exact: true }).selectOption({ label: 'Soulignée' });
  await expect(field).toHaveCSS('border-top-width', '0px');
  await expect(field).toHaveCSS('border-bottom-width', '2px');
  await admin.getByText('Boutons', { exact: true }).click();
  await admin.getByLabel('Casse des boutons').selectOption({ label: 'Majuscules' });
  await expect(preview.locator('.ol-form .ol-button')).toHaveCSS('text-transform', 'uppercase');
  if (process.env.SHOTS) await admin.screenshot({ path: `${process.env.SHOTS}/theme-composants.png` });
  await admin.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(admin.getByText('Thème enregistré')).toBeVisible();

  await admin.request.put(`${ready.url}/api/settings`, { data: { activeThemeId: copy._id } });
  const html = await (await admin.request.get(ready.url)).text();
  expect(html).toContain('--ol-field-radius:999px;');
  expect(problems).toEqual([]);
});
