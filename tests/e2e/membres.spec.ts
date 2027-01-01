import { expect, PASSWORD, test } from './fixtures';

test.use({ isolate: 'membres' });

test('barres latérales redimensionnables et mémorisées', async ({ admin, ready, problems }) => {
  const res = await admin.request.post(`${ready.url}/api/pages`, { data: { title: 'Panneaux' } });
  const page = (await res.json()) as { _id: string };
  await admin.goto(`${ready.url}/admin/pages/${page._id}`);
  const palette = admin.locator('.palette');
  const inspector = admin.locator('.inspector');
  const width = async (l: typeof palette) => Math.round((await l.boundingBox())!.width);
  expect(await width(palette)).toBe(220);

  const drag = async (name: string, dx: number) => {
    const box = (await admin.getByRole('separator', { name }).boundingBox())!;
    const [x, y] = [box.x + box.width / 2, box.y + 200];
    await admin.mouse.move(x, y);
    await admin.mouse.down();
    // Le trajet passe au-dessus de l'iframe du canevas.
    await admin.mouse.move(x + dx, y, { steps: 8 });
    await admin.mouse.up();
  };
  await drag('Largeur de la palette', 80);
  expect(await width(palette)).toBe(300);
  await drag('Largeur des propriétés', -100);
  expect(await width(inspector)).toBe(430);
  await drag('Largeur des propriétés', 900);
  expect(await width(inspector)).toBe(260);

  await admin.reload();
  await expect(palette).toBeVisible();
  expect(await width(palette)).toBe(300);
  await admin.getByRole('separator', { name: 'Largeur de la palette' }).press('ArrowLeft');
  expect(await width(palette)).toBe(290);
  await admin.getByRole('separator', { name: 'Largeur de la palette' }).dblclick();
  expect(await width(palette)).toBe(220);
  expect(problems).toEqual([]);
});

test('variables et bloc réservé aux personnes connectées', async ({ admin, ready, problems, browser }) => {
  const res = await admin.request.post(`${ready.url}/api/pages`, { data: { title: 'Club' } });
  const page = (await res.json()) as { _id: string; slug: string };
  await admin.goto(`${ready.url}/admin/pages/${page._id}`);
  const canvas = admin.frameLocator('iframe[title="Aperçu du site"]');
  await admin.locator('[data-type="paragraph"]').click();
  const text = admin.getByRole('textbox', { name: 'Texte', exact: true });
  await text.fill('Bienvenue sur ');
  await admin.getByRole('toolbar', { name: 'Mise en forme' }).getByRole('combobox', { name: 'Insérer une variable' }).selectOption('page');
  await expect(text).toHaveText('Bienvenue sur {{page}}');
  await expect(canvas.getByText('Bienvenue sur Club')).toBeVisible();

  await admin.getByRole('tab', { name: 'Disposition' }).click();
  await admin.getByLabel('Visible par').selectOption('members');
  await expect(canvas.locator('[data-block][data-restricted]')).toHaveCount(1);
  await expect(admin.locator('.save')).toHaveText('Brouillon enregistré');
  await admin.getByRole('button', { name: 'Publier' }).click();
  await expect(admin.getByText('Page publiée')).toBeVisible();

  const ctx = await browser.newContext();
  const visitor = await ctx.newPage();
  await visitor.goto(`${ready.url}/${page.slug}`);
  await expect(visitor.getByText('Bienvenue sur Club')).toHaveCount(0);
  await visitor.goto(`${ready.url}/espace-membre/connexion?suite=/${page.slug}`);
  await visitor.getByLabel('Courriel').fill('admin@test.ca');
  await visitor.getByLabel('Mot de passe').fill(PASSWORD);
  await visitor.getByRole('button', { name: 'Se connecter' }).click();
  await expect(visitor.getByText('Bienvenue sur Club')).toBeVisible();
  await visitor.screenshot({ path: 'test-results/membre.png' });
  await ctx.close();
  expect(problems).toEqual([]);
});
