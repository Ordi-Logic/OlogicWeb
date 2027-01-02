import type { Page } from '@playwright/test';
import { expect, PASSWORD, test } from './fixtures';

test.use({ isolate: 'installation' });

const canvas = (page: Page) => page.frameLocator('iframe[title="Aperçu du site"]');
const saved = (page: Page) => expect(page.locator('.save')).toHaveText('Brouillon enregistré');

async function dragTo(page: Page, from: { x: number; y: number }, to: { x: number; y: number }) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 12, from.y + 12, { steps: 3 });
  await page.waitForTimeout(80);
  await page.mouse.move(to.x, to.y, { steps: 10 });
  await page.waitForTimeout(80);
  await page.mouse.move(to.x + 1, to.y + 1);
  await page.mouse.up();
}
const center = async (l: ReturnType<Page['locator']>) => { await l.scrollIntoViewIfNeeded(); const b = (await l.boundingBox())!; return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };

test('de l’installation à la page publiée', async ({ page, site, problems, browser }) => {
  await page.goto(`${site.url}/`);
  await expect(page).toHaveURL(/\/admin\/setup/);
  for (const [label, value] of [["Jeton d'installation", site.token], ['Nom du site', 'Atelier Nord'], ['Votre nom', 'Ada'], ['Courriel', 'admin@test.ca'], ['Mot de passe', PASSWORD]]) await page.getByLabel(label).fill(value);
  await page.getByRole('button', { name: 'Créer le site' }).click();
  await expect(page.getByRole('heading', { name: 'Que voulez-vous faire?' })).toBeVisible();

  await page.getByRole('button', { name: 'Se déconnecter' }).click();
  await page.getByLabel('Courriel').fill('admin@test.ca');
  await page.getByLabel('Mot de passe').fill(PASSWORD);
  await page.getByRole('button', { name: 'Se connecter' }).click();

  await page.getByRole('navigation', { name: 'Administration' }).getByRole('link', { name: 'Pages', exact: true }).click();
  await page.getByRole('button', { name: 'Nouvelle page' }).click();
  await page.getByLabel('Titre').fill('Été 2027');
  await page.getByRole('radio', { name: /Page vierge/ }).click();
  await page.getByRole('button', { name: 'Créer la page' }).click();
  await expect(page.locator('.editor-title')).toHaveText('Été 2027');

  // Glisser une grille à trois colonnes, puis un titre dans la colonne du milieu.
  await page.getByRole('tab', { name: 'Grilles' }).click();
  await dragTo(page, await center(page.locator('[data-grid="col-3"]')), await center(canvas(page).locator('[data-section]').first()));
  await expect(canvas(page).locator('[data-section]')).toHaveCount(2);
  await page.getByRole('tab', { name: 'Blocs' }).click();
  const zones = canvas(page).locator('.ed-zone');
  await expect(zones).toHaveCount(4);
  const three = canvas(page).locator('[data-section]').filter({ has: page.locator('xpath=self::*') }).nth(1);
  const target = (await three.locator('.ed-zone').count()) === 3 ? three : canvas(page).locator('[data-section]').first();
  await dragTo(page, await center(page.locator('[data-type="title"]')), await center(target.locator('.ed-zone').nth(1)));
  const block = canvas(page).locator('[data-block]');
  await expect(block).toHaveCount(1);
  await expect(block).toHaveCSS('grid-column-start', '5');
  await expect(block).toHaveCSS('grid-column-end', 'span 4');
  await page.getByLabel('Texte', { exact: true }).fill('Bonjour le Nord');

  // Redimensionner vers la droite, puis tirer la marge du haut.
  const box = (await target.locator('.ol-grid').boundingBox())!;
  const handle = await center(block.locator('.ed-size-e'));
  await page.mouse.move(handle.x, handle.y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width - 30, handle.y, { steps: 8 });
  await page.mouse.up();
  await expect(block).toHaveCSS('grid-column-end', 'span 8');
  const margin = await center(block.locator('.ed-margin-top'));
  await page.mouse.move(margin.x, margin.y);
  await page.mouse.down();
  await page.mouse.move(margin.x, margin.y + 30, { steps: 6 });
  await page.mouse.up();
  const top = parseFloat(await block.evaluate((e) => getComputedStyle(e).marginTop));
  expect(top).toBeGreaterThan(20);

  // Annuler et rétablir le dernier geste d'un seul coup.
  await page.getByRole('button', { name: 'Annuler' }).first().click();
  await expect(block).toHaveCSS('margin-top', '0px');
  await page.getByRole('button', { name: 'Rétablir' }).first().click();
  await expect(block).toHaveCSS('margin-top', `${top}px`);

  // Déplacer le bloc dans la première colonne.
  const at = (await block.locator('h2').boundingBox())!;
  await dragTo(page, { x: at.x + 20, y: at.y + at.height / 2 }, { x: box.x + 60, y: at.y + at.height / 2 });
  await expect(block).toHaveCSS('grid-column-start', '1');

  // CSS du bloc, puis publication.
  await page.getByLabel('Réglages avancés').check();
  await page.getByRole('tab', { name: 'CSS' }).click();
  await page.locator('.cm-content').fill('h2 { letter-spacing: 3px; }');
  await expect(block.locator('h2')).toHaveCSS('letter-spacing', '3px');
  await saved(page);
  expect((await page.request.get(`${site.url}/ete-2027`)).status()).toBe(404);
  await page.getByRole('button', { name: 'Publier' }).click();
  await expect(page.getByText('Page publiée')).toBeVisible();

  const visitor = await browser.newPage();
  await visitor.goto(`${site.url}/ete-2027`);
  const h2 = visitor.getByRole('heading', { name: 'Bonjour le Nord' });
  await expect(h2).toHaveCSS('letter-spacing', '3px');
  await expect(visitor.locator('.ol-b-title')).toHaveCSS('margin-top', `${top}px`);
  await visitor.setViewportSize({ width: 390, height: 800 });
  await expect(visitor.locator('.ol-b-title')).toHaveCSS('grid-column-end', 'span 12');
  await expect(visitor.locator('.ol-site-header a[href="/services"]')).toBeHidden();
  await visitor.getByRole('button', { name: 'Menu' }).click();
  await expect(visitor.locator('.ol-site-header a[href="/services"]')).toBeVisible();
  expect(await visitor.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await visitor.close();

  // Un clic dans la palette ajoute aussi un bloc; quitter enregistre sans rien demander.
  await page.locator('[data-type="separator"]').click();
  await expect(block).toHaveCount(2);
  await page.getByRole('button', { name: 'Retour aux pages' }).click();
  await expect(page.getByRole('row', { name: /Été 2027/ })).toContainText('Modifications à publier');
  // 401 attendu avant la connexion, 404 attendu avant la publication.
  expect(problems.filter((p) => !/40[14]/.test(p))).toEqual([]);
});

test('texte riche et disposition mobile', async ({ admin: page, ready }) => {
  await page.goto(`${ready.url}/admin/pages/page-accueil`);
  const text = canvas(page).locator('.ol-b-paragraph').first();
  await text.click();
  const rich = page.getByRole('textbox', { name: 'Texte', exact: true });
  await rich.fill('Texte modifié');
  await expect(text).toContainText('Texte modifié');
  await page.keyboard.press('Control+a');
  await page.getByRole('button', { name: 'Gras' }).click();
  await expect(text.locator('strong')).toHaveText('Texte modifié');

  await page.getByRole('button', { name: 'Mobile' }).click();
  await page.getByRole('tab', { name: 'Disposition' }).click();
  await expect(page.getByText('Disposition automatique')).toBeVisible();
  await page.getByLabel('Largeur (colonnes)').fill('6');
  await expect(text).toHaveCSS('grid-column-end', 'span 6');
  await page.getByRole('button', { name: 'Ordinateur' }).click();
  await expect(text).toHaveCSS('grid-column-end', 'span 6');
  await saved(page);
});
