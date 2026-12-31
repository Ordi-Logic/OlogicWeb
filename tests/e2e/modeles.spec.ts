import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

test.use({ isolate: 'modeles' });

const canvas = (page: Page) => page.frameLocator('iframe[title="Aperçu du site"]');
const save = async (page: Page) => {
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await expect(page.locator('.save')).toHaveText('Enregistré');
};

test('un bloc modèle créé, inséré dans une page et un article, puis modifié', async ({ admin: page, ready, problems, browser }) => {
  await page.getByRole('link', { name: 'Blocs modèles' }).click();
  await page.getByRole('button', { name: 'Nouveau bloc modèle' }).click();
  await page.getByLabel('Nom').fill('Atelier');
  await page.getByRole('button', { name: 'Créer', exact: true }).click();

  // Trois champs, dont le nom technique suit le libellé.
  for (const [i, label, type] of [[1, 'Date', 'date'], [2, 'Heure', 'time'], [3, 'Lieu', 'text']] as const) {
    await page.getByRole('button', { name: 'Ajouter un champ' }).click();
    const field = page.locator('fieldset.item').nth(i - 1);
    await field.getByLabel('Libellé').fill(label);
    await field.getByLabel('Type').selectOption(type);
    await expect(field.getByLabel('Nom', { exact: true })).toHaveValue(label.toLowerCase());
  }
  await page.locator('[data-type="title"]').click();
  await page.getByLabel('Texte', { exact: true }).fill('Atelier du {{date}}');
  await page.locator('[data-type="paragraph"]').click();
  await page.getByRole('textbox', { name: 'Texte', exact: true }).fill('À {{heure}}, {{lieu}}');
  // Dans l'éditeur du modèle, les champs restent visibles tels quels.
  await expect(canvas(page).getByRole('heading', { name: 'Atelier du {{date}}' })).toBeVisible();
  // Un bloc sélectionné, on revient aux réglages du modèle sans chercher une zone vide.
  await page.getByRole('button', { name: 'Réglages du modèle' }).click();
  await expect(page.getByLabel('Nom du modèle')).toHaveValue('Atelier');
  await save(page);
  const templateUrl = page.url();

  // Page : le formulaire apparaît à l'insertion.
  await page.goto(`${ready.url}/admin/pages`);
  await page.getByRole('button', { name: 'Nouvelle page' }).click();
  await page.getByLabel('Titre').fill('Horaire');
  await page.getByRole('radio', { name: /Page vierge/ }).click();
  await page.getByRole('button', { name: 'Créer la page' }).click();
  await page.getByRole('button', { name: 'Atelier', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Atelier' });
  await dialog.getByLabel('Date').fill('2027-01-05');
  await dialog.getByLabel('Heure').fill('19:00');
  await dialog.getByLabel('Lieu').fill('Gymnase');
  await dialog.getByRole('button', { name: 'Insérer' }).click();
  await expect(canvas(page).getByRole('heading', { name: 'Atelier du mardi 5 janvier 2027' })).toBeVisible();
  await page.getByLabel('Lieu').fill('Aréna');
  await expect(canvas(page).getByText('À 19:00, Aréna')).toBeVisible();
  await page.getByRole('button', { name: 'Publier' }).click();
  await expect(page.getByText('Page publiée')).toBeVisible();

  // Article : une liste de blocs, avec l'aperçu avant publication.
  await page.goto(`${ready.url}/admin/articles/nouveau`);
  await page.getByLabel('Titre', { exact: true }).fill('Rentrée');
  await page.getByRole('group', { name: 'Ajouter un bloc' }).getByRole('button', { name: 'Paragraphe' }).click();
  await page.getByRole('textbox', { name: 'Texte', exact: true }).fill('Voici la prochaine rencontre.');
  await page.getByRole('group', { name: 'Ajouter un bloc' }).getByRole('button', { name: 'Atelier' }).click();
  const block = page.getByRole('region', { name: 'Atelier (bloc 2)' });
  await block.getByLabel('Date').fill('2027-02-09');
  await block.getByLabel('Heure').fill('18:30');
  await block.getByLabel('Lieu').fill('Bibliothèque');
  // Un changement propre à cet article : le modèle et les autres publications restent tels quels.
  await block.getByRole('button', { name: 'Personnaliser ce bloc seulement' }).click();
  await block.getByRole('textbox', { name: 'Texte', exact: true }).last().fill('Exceptionnellement à {{heure}}, {{lieu}}');
  const [preview] = await Promise.all([page.waitForEvent('popup'), page.getByRole('button', { name: 'Aperçu', exact: true }).click()]);
  await expect(preview.getByRole('heading', { name: 'Atelier du mardi 9 février 2027' })).toBeVisible();
  await preview.close();
  await page.getByRole('button', { name: 'Publier' }).click();
  await expect(page.getByText('Article publié')).toBeVisible();

  const visitor = await browser.newPage();
  await visitor.goto(`${ready.url}/articles/rentree`);
  await expect(visitor.getByText('Voici la prochaine rencontre.')).toBeVisible();
  await expect(visitor.getByText('Exceptionnellement à 18:30, Bibliothèque')).toBeVisible();
  // Les blocs d'un modèle restent alignés avec le texte de l'article.
  const left = async (name: string) => (await visitor.getByText(name).boundingBox())!.x;
  expect(await left('Exceptionnellement à 18:30, Bibliothèque')).toBe(await left('Voici la prochaine rencontre.'));
  await visitor.setViewportSize({ width: 390, height: 800 });
  expect(await visitor.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

  // Le modèle change : les blocs déjà insérés le suivent.
  await page.goto(templateUrl);
  await canvas(page).locator('.ol-b-title').click();
  await page.getByLabel('Texte', { exact: true }).fill('Rencontre du {{date}}');
  await save(page);
  await visitor.goto(`${ready.url}/horaire`);
  await expect(visitor.getByRole('heading', { name: 'Rencontre du mardi 5 janvier 2027' })).toBeVisible();
  await expect(visitor.getByText('À 19:00, Aréna')).toBeVisible();
  await visitor.close();
  expect(problems).toEqual([]);
});

test('un champ image remplace l’image du modèle à l’insertion', async ({ admin: page, ready, problems }) => {
  await page.getByRole('link', { name: 'Blocs modèles' }).click();
  await page.getByRole('button', { name: 'Nouveau bloc modèle' }).click();
  await page.getByLabel('Nom').fill('Affiche');
  await page.getByRole('button', { name: 'Créer', exact: true }).click();

  await page.locator('[data-type="image"]').click();
  await page.getByRole('button', { name: 'Ajouter une image' }).click();
  await page.getByLabel('Fichier').fill('/assets/demo/collines.svg');
  await page.getByRole('button', { name: 'Réglages du modèle' }).click();
  await page.getByRole('button', { name: 'Ajouter un champ' }).click();
  await page.getByLabel('Libellé').fill('Photo');
  await page.getByLabel('Type').selectOption('image');
  // La seule image du modèle est choisie d'office.
  await expect(page.getByLabel('Image du modèle à remplacer').locator('option:checked')).toHaveText('1. Images : collines.svg');
  await save(page);

  await page.goto(`${ready.url}/admin/pages`);
  await page.getByRole('button', { name: 'Nouvelle page' }).click();
  await page.getByLabel('Titre').fill('Affiches');
  await page.getByRole('radio', { name: /Page vierge/ }).click();
  await page.getByRole('button', { name: 'Créer la page' }).click();
  await page.getByRole('button', { name: 'Affiche', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Affiche' });
  const picker = page.getByRole('dialog', { name: 'Choisir une image' });
  // Échap ferme la liste des médias, pas la fenêtre d'insertion.
  await dialog.getByRole('button', { name: 'Choisir une image' }).click();
  await page.keyboard.press('Escape');
  await expect(picker).toBeHidden();
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Choisir une image' }).click();
  await picker.getByRole('button', { name: 'ville (exemple)' }).click();
  await dialog.getByRole('button', { name: 'Insérer' }).click();
  await expect(canvas(page).locator('img[src*="ville.svg"]')).toBeVisible();
  // Retirer le choix redonne l'image du modèle.
  await page.getByRole('button', { name: "Retirer l'image" }).click();
  await expect(canvas(page).locator('img[src*="collines.svg"]')).toBeVisible();
  expect(problems).toEqual([]);
});
