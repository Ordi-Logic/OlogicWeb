import { expect, test } from './fixtures';

test('section réductible : régler dans l’éditeur, publier, ouvrir sur le site', async ({ admin, ready, problems, browser }) => {
  const created = (await (await admin.request.post(`${ready.url}/api/pages`, { data: { title: 'Horaire du club' } })).json()) as { _id: string; slug: string };
  await admin.goto(`${ready.url}/admin/pages/${created._id}`);
  const canvas = admin.frameLocator('iframe[title="Aperçu du site"]');
  await admin.locator('[data-type="title"].palette-item').click();
  await admin.getByRole('textbox', { name: 'Texte', exact: true }).fill('Le samedi');
  await admin.getByRole('tab', { name: 'Structure' }).click();
  await admin.getByRole('complementary').getByRole('button', { name: 'Contenu', exact: true }).click();
  await admin.getByLabel('Section réductible').check();
  await admin.getByRole('textbox', { name: 'Titre affiché' }).fill('Nos heures');
  await expect(canvas.getByRole('heading', { name: 'Nos heures' })).toBeVisible();
  await expect(canvas.getByText('Le samedi')).toBeVisible();

  await expect(admin.locator('.save')).toHaveText('Brouillon enregistré');
  await admin.getByRole('button', { name: 'Publier' }).click();
  await expect.poll(async () => (await (await fetch(`${ready.url}/${created.slug}`)).text()).includes('Nos heures')).toBe(true);

  for (const viewport of [{ width: 1280, height: 800 }, { width: 390, height: 780 }]) {
    const ctx = await browser.newContext({ viewport });
    const visitor = await ctx.newPage();
    await visitor.goto(`${ready.url}/${created.slug}`);
    const text = visitor.getByText('Le samedi');
    await expect(text).toBeHidden();
    await visitor.getByText('Nos heures').click();
    await expect(text).toBeVisible();
    await visitor.getByText('Nos heures').click();
    await expect(text).toBeHidden();
    // Une ancre vers le contenu ouvre la section.
    const id = await visitor.locator('.ol-b-title :is(h1,h2,h3,h4)').evaluate((el) => (el.id ||= 'cible'));
    await visitor.evaluate((hash) => (location.hash = hash), id);
    await expect(text).toBeVisible();
    await ctx.close();
  }
  expect(problems).toEqual([]);
});
