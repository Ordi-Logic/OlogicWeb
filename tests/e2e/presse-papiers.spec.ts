import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

test.use({ isolate: 'presse-papiers' });

const canvas = (page: Page) => page.frameLocator('iframe[title="Aperçu du site"]');
const main = (page: Page) => canvas(page).locator('main');
const saved = (page: Page) => expect(page.locator('.save')).toHaveText('Brouillon enregistré');
async function newPage(page: Page, url: string, title: string) {
  const res = await page.request.post(`${url}/api/pages`, { data: { title, slug: title.toLowerCase() } });
  expect(res.ok(), await res.text()).toBe(true);
  return ((await res.json()) as { _id: string })._id;
}

test('copier un bloc et une section d’une page à l’autre', async ({ admin, ready, problems }) => {
  await admin.goto(`${ready.url}/admin/pages/page-accueil`);
  const title = main(admin).locator('.ol-b-title').first();
  const heading = title.locator('h1,h2,h3');
  const text = (await heading.innerText()).trim();
  await title.click();
  await admin.keyboard.press('Control+c');
  await expect(admin.getByText('Bloc copié')).toBeVisible();

  await admin.goto(`${ready.url}/admin/pages/${await newPage(admin, ready.url, 'Copie')}`);
  await admin.getByRole('button', { name: 'Coller' }).click();
  await expect(main(admin).locator('[data-block]')).toHaveCount(1);
  await expect(main(admin).locator('[data-block]')).toContainText(text);
  // Au clavier, sous le bloc choisi.
  await admin.keyboard.press('Control+v');
  await expect(main(admin).locator('[data-block]')).toHaveCount(2);
  await admin.keyboard.press('Control+z');
  await expect(main(admin).locator('[data-block]')).toHaveCount(1);
  await saved(admin);

  await admin.goto(`${ready.url}/admin/pages/page-accueil`);
  const section = main(admin).locator('[data-section]').first();
  await expect(section.locator('[data-block]').first()).toBeVisible();
  const count = await section.locator('[data-block]').count();
  await section.click({ position: { x: 3, y: 3 } });
  await canvas(admin).getByRole('button', { name: 'Copier la section' }).click();
  await admin.goto(`${ready.url}/admin/pages/${await newPage(admin, ready.url, 'Section')}`);
  await admin.getByRole('button', { name: 'Coller' }).click();
  await expect(main(admin).locator('[data-block]')).toHaveCount(count);
  await saved(admin);
  expect(problems).toEqual([]);
});

test('un bloc illisible n’emporte pas l’éditeur', async ({ admin, ready }) => {
  const block = (id: string, type: string, props: object, row: number) => ({ id, type, props, style: {}, css: '', binding: null, layout: { desktop: { col: 1, span: 12, row, rowSpan: 1 } } });
  // Des réglages que l'enregistrement refuserait, comme une donnée abîmée dans le stockage.
  await admin.route('**/api/pages/page-accueil', async (route) => {
    const page = await (await route.fetch()).json();
    page.draft.layout = { sections: [{ id: 's1', name: '', zones: [], width: 'contained', style: {}, blocks: [block('b1', 'paragraph', { html: '<p>Toujours là</p>' }, 1), block('b2', 'cards', { items: 5 }, 2)] }] };
    await route.fulfill({ json: page });
  });
  await admin.goto(`${ready.url}/admin/pages/page-accueil`);
  await expect(main(admin).getByText('Toujours là')).toBeVisible();
  const broken = main(admin).getByText('Ce bloc ne peut pas être affiché');
  await broken.click();
  await expect(admin.getByText('Les réglages de ce bloc ne peuvent pas être affichés.')).toBeVisible();
  await admin.getByRole('button', { name: 'Supprimer le bloc' }).click();
  await expect(broken).toHaveCount(0);
  await expect(main(admin).getByText('Toujours là')).toBeVisible();
});
