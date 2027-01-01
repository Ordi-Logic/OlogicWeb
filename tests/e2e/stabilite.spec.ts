// Saisie et fenêtres qui ne doivent pas se perdre, et erreurs qui doivent se voir.
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

test.use({ isolate: 'stabilite' });

const canvas = (page: Page) => page.frameLocator('iframe[title="Aperçu du site"]');

/** Page avec une bannière, ouverte dans l'éditeur, le bloc sélectionné. */
async function editHero(admin: Page, url: string, title: string) {
  const page = await (await admin.request.post(`${url}/api/pages`, { data: { title } })).json();
  const blocks = [{ id: 'h', type: 'hero', props: { text: 'Bannière' }, layout: { desktop: { col: 1, span: 12, row: 1, rowSpan: 1 } } }];
  const res = await admin.request.put(`${url}/api/pages/${page._id}`, { data: { version: page.version, slug: page.slug, draft: { ...page.draft, layout: { sections: [{ id: 's', name: '', css: '', blocks }] } } } });
  expect(res.ok(), await res.text()).toBe(true);
  await admin.goto(`${url}/admin/pages/${page._id}`);
  await canvas(admin).locator('[data-block]').click();
  return page._id as string;
}

test('un nombre se tape en entier avant d’être borné', async ({ admin, ready }) => {
  await editHero(admin, ready.url, 'Nombre');
  const height = admin.getByLabel('Hauteur minimale (px)');
  await height.fill('');
  await height.pressSequentially('500');
  await expect(height).toHaveValue('500');
  await height.fill('50');
  await height.blur();
  await expect(height).toHaveValue('160');
});

test('Suppr ne retire rien derrière la médiathèque', async ({ admin, ready }) => {
  await editHero(admin, ready.url, 'Clavier');
  await admin.getByRole('button', { name: 'Choisir une image' }).first().click();
  const dialog = admin.getByRole('dialog', { name: 'Choisir une image' });
  await dialog.getByRole('button', { name: 'Fermer' }).focus();
  await admin.keyboard.press('Delete');
  await admin.keyboard.press('Backspace');
  await admin.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(canvas(admin).locator('[data-block]')).toHaveCount(1);
});

test('publier pendant un enregistrement lent ne crée pas de faux conflit', async ({ admin, ready }) => {
  const id = await editHero(admin, ready.url, 'Lent');
  await admin.route(`**/api/pages/${id}`, async (route) => {
    if (route.request().method() === 'PUT') await new Promise((r) => setTimeout(r, 2500));
    await route.continue();
  });
  const text = admin.getByLabel('Titre', { exact: true });
  await text.fill('Premier');
  await expect(admin.locator('.save')).toHaveText('Enregistrement…');
  // La sauvegarde automatique de cette seconde saisie attend déjà quand « Publier » attend à son tour.
  await text.fill('Second');
  await admin.waitForTimeout(1400);
  await admin.getByRole('button', { name: 'Publier' }).click();
  await expect(admin.getByText('Page publiée')).toBeVisible({ timeout: 20000 });
  await expect(admin.getByRole('button', { name: 'Charger l\'autre version' })).toHaveCount(0);
  await expect(admin.locator('.save')).toHaveText('Brouillon enregistré');
});

test('un éditeur qui ne se charge pas le dit, et se relance', async ({ admin, ready }) => {
  const page = await (await admin.request.post(`${ready.url}/api/pages`, { data: { title: 'Panne' } })).json();
  await admin.route('**/api/editor/context*', (route) => route.fulfill({ status: 500, json: { error: 'Panne d’essai' } }));
  await admin.goto(`${ready.url}/admin/pages/${page._id}`);
  await expect(admin.getByText('Panne d’essai')).toBeVisible({ timeout: 15000 });
  await admin.unroute('**/api/editor/context*');
  await admin.getByRole('button', { name: 'Réessayer' }).click();
  await expect(admin.locator('.editor-title')).toHaveText('Panne');
});

test('la fenêtre de session expirée résiste à Échap', async ({ admin, ready }) => {
  await admin.goto(`${ready.url}/admin/articles/nouveau`);
  await admin.getByLabel('Titre', { exact: true }).fill('À garder');
  await admin.context().clearCookies();
  await admin.keyboard.press('Control+s');
  const dialog = admin.getByRole('dialog', { name: 'Session expirée' });
  await expect(dialog).toBeVisible();
  for (let i = 0; i < 5; i++) await admin.keyboard.press('Escape');
  await expect(dialog).toBeVisible();
  // L'écran garde ses droits derrière la reconnexion.
  await expect(admin.getByRole('button', { name: 'Enregistrer le brouillon' })).toHaveCount(1);
});
