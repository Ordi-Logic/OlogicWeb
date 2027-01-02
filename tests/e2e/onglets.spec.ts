import { expect, test } from './fixtures';

test('onglets : remplir dans l’éditeur, publier, changer d’onglet', async ({ admin, ready, problems, browser }) => {
  const created = (await (await admin.request.post(`${ready.url}/api/pages`, { data: { title: 'Club' } })).json()) as { _id: string; slug: string };
  await admin.goto(`${ready.url}/admin/pages/${created._id}`);
  const canvas = admin.frameLocator('iframe[title="Aperçu du site"]');
  const palette = (type: string) => admin.locator(`[data-type="${type}"].palette-item`);
  await palette('tabs').click();
  const tabs = canvas.locator('.ol-b-tabs');
  await expect(tabs.getByRole('tab')).toHaveText(['Premier onglet', 'Deuxième onglet']);
  // Le bloc choisi reçoit les ajouts dans l'onglet affiché.
  await palette('title').click();
  await expect(canvas.getByRole('tabpanel', { name: 'Premier onglet' }).locator('.ol-b-title')).toHaveCount(1);

  await tabs.getByRole('tab', { name: 'Deuxième onglet' }).click();
  await expect(canvas.getByText('Onglet vide : glissez un bloc ici')).toBeVisible();
  // Glisser dans l'onglet vide.
  await palette('paragraph').dragTo(canvas.getByText('Onglet vide : glissez un bloc ici'));
  const second = canvas.getByRole('tabpanel', { name: 'Deuxième onglet' });
  await expect(second.locator('.ol-b-paragraph')).toHaveCount(1);
  await admin.getByRole('textbox', { name: 'Texte', exact: true }).fill('Le samedi matin.');
  await expect(second.getByText('Le samedi matin.')).toBeVisible();

  // Dupliquer emporte le contenu; annuler le retire.
  await tabs.getByRole('tab', { name: 'Deuxième onglet' }).click();
  await canvas.getByRole('button', { name: 'Dupliquer', exact: true }).click();
  await expect(canvas.locator('.ol-b-paragraph')).toHaveCount(2);
  await canvas.locator('[data-block]').first().press('Control+z');
  await expect(canvas.locator('.ol-b-paragraph')).toHaveCount(1);

  // Retirer un onglet retire ses blocs; annuler les rend.
  await tabs.getByRole('tab', { name: 'Premier onglet' }).click();
  await admin.locator('.fold > summary').first().click();
  await admin.locator('.fold[open]').getByRole('button', { name: 'Retirer' }).click();
  await expect(canvas.locator('.ol-b-title')).toHaveCount(0);
  await canvas.locator('[data-block]').first().press('Control+z');
  await expect(canvas.locator('.ol-b-title')).toHaveCount(1);

  await admin.getByRole('tab', { name: 'Structure' }).click();
  await expect(admin.locator('.save')).toHaveText('Brouillon enregistré');
  await admin.getByRole('button', { name: 'Publier' }).click();
  await expect.poll(async () => (await (await fetch(`${ready.url}/${created.slug}`)).text()).includes('Le samedi matin.')).toBe(true);

  for (const viewport of [{ width: 1280, height: 800 }, { width: 390, height: 780 }]) {
    const ctx = await browser.newContext({ viewport });
    const visitor = await ctx.newPage();
    await visitor.goto(`${ready.url}/${created.slug}`);
    const text = visitor.getByText('Le samedi matin.');
    await expect(text).toBeHidden();
    await visitor.getByRole('tab', { name: 'Deuxième onglet' }).click();
    await expect(text).toBeVisible();
    await visitor.getByRole('tab', { name: 'Deuxième onglet' }).press('ArrowRight');
    await expect(text).toBeHidden();
    await expect(visitor.getByRole('tab', { name: 'Premier onglet' })).toBeFocused();
    await ctx.close();
  }
  // Sans JavaScript, tout se lit à la suite.
  const plain = await browser.newContext({ javaScriptEnabled: false });
  const reader = await plain.newPage();
  await reader.goto(`${ready.url}/${created.slug}`);
  await expect(reader.getByText('Le samedi matin.')).toBeVisible();
  await plain.close();
  expect(problems).toEqual([]);
});

test('onglets dans un article et dans un bloc modèle', async ({ admin, ready, problems }) => {
  await admin.goto(`${ready.url}/admin/blocs-modeles`);
  const model = (await (await admin.request.post(`${ready.url}/api/blockTemplates`, { data: { name: 'Fiche à onglets' } })).json()) as { _id: string };
  await admin.goto(`${ready.url}/admin/blocs-modeles/${model._id}`);
  const canvas = admin.frameLocator('iframe[title="Aperçu du site"]');
  await admin.locator('[data-type="tabs"].palette-item').click();
  await admin.locator('[data-type="title"].palette-item').click();
  await expect(canvas.getByRole('tabpanel').locator('.ol-b-title')).toHaveCount(1);

  const post = (await (await admin.request.post(`${ready.url}/api/posts`, { data: { title: 'Rentrée', slug: 'rentree' } })).json()) as { _id: string };
  await admin.goto(`${ready.url}/admin/articles/${post._id}`);
  await admin.locator('.block-add').getByRole('button', { name: 'Onglets', exact: true }).click();
  const tab = admin.locator('.block-tab').first();
  await tab.locator('summary').click();
  await tab.locator('.block-add').getByRole('button', { name: 'Titre', exact: true }).click();
  await tab.getByRole('textbox', { name: 'Texte', exact: true }).fill('Dans l’onglet');
  await expect(tab.locator('summary').first()).toContainText('Blocs : 1');
  await admin.getByRole('button', { name: /Enregistrer/ }).first().click();
  await expect.poll(async () => JSON.stringify(((await (await admin.request.get(`${ready.url}/api/posts/${post._id}`)).json()) as { layout: unknown }).layout)).toContain('"parent"');
  expect(problems).toEqual([]);
});
