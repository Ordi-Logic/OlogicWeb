import { expect, PASSWORD, test } from './fixtures';

test.use({ isolate: 'menus' });

test('catégories, menu à sous-menus et bloc Connexion', async ({ admin, ready, problems, browser }) => {
  // Catégories : une principale et une sous-catégorie.
  await admin.goto(`${ready.url}/admin/categories`);
  const add = async (name: string) => {
    await admin.getByRole('textbox', { name: 'Nom de la nouvelle catégorie' }).fill(name);
    await admin.getByRole('button', { name: 'Ajouter' }).click();
    await expect(admin.getByRole('region', { name })).toBeVisible();
  };
  await add('Recettes');
  await add('Desserts');
  const desserts = admin.getByRole('region', { name: 'Desserts' });
  await desserts.getByLabel('Catégorie parente').selectOption({ label: 'Recettes' });
  await desserts.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(admin.getByText('Catégorie enregistrée')).toBeVisible();

  // Un article dans deux catégories.
  await admin.goto(`${ready.url}/admin/articles/nouveau`);
  await admin.getByRole('textbox', { name: 'Titre', exact: true }).fill('Tarte aux pommes');
  await admin.getByRole('checkbox', { name: 'Desserts' }).check();
  await admin.getByRole('checkbox', { name: 'Nouvelles' }).check();
  await admin.getByRole('button', { name: 'Publier' }).click();
  await expect(admin.getByText('Article publié')).toBeVisible();

  // La liste des menus précède leur configuration.
  await admin.goto(`${ready.url}/admin/menus`);
  await expect(admin.getByRole('link', { name: 'Menu principal' })).toBeVisible();
  await admin.getByRole('button', { name: 'Nouveau menu' }).click();
  await expect(admin).toHaveURL(/\/admin\/menus\/x/);
  const menuId = admin.url().split('/').pop()!;
  await admin.getByLabel('Nom du menu').fill('Navigation');
  await admin.getByRole('button', { name: 'Ajouter un élément' }).click();
  await admin.getByLabel('Destination').selectOption({ label: 'Catégorie : Recettes' });
  await admin.getByLabel('Articles en sous-menu').fill('5');
  await admin.getByLabel('Présentation du sous-menu').selectOption('panel');
  await admin.getByRole('button', { name: 'Ajouter un élément' }).click();
  await admin.getByLabel('Libellé').nth(1).fill('Services');
  await admin.getByRole('button', { name: 'Ajouter un sous-élément à Services' }).click();
  await admin.getByLabel('Libellé').nth(2).fill('Conseil');
  await admin.getByRole('button', { name: 'Ajouter un sous-élément à Conseil' }).click();
  await admin.getByLabel('Libellé').nth(3).fill('Audit');
  await admin.getByLabel('Adresse').last().fill('/services');
  await admin.getByRole('button', { name: 'Ajouter un élément' }).click();
  await admin.getByLabel('Libellé').nth(4).fill('Réservé');
  await admin.getByLabel('Adresse').last().fill('/dossier');
  await admin.getByLabel('Visible par').last().selectOption('members');
  await admin.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(admin.getByText('Menu enregistré')).toBeVisible();
  await admin.screenshot({ path: 'test-results/menu-admin.png', fullPage: true });

  const at = (row: number) => ({ desktop: { col: 1, span: 12, row, rowSpan: 1 } });
  const page = await (await admin.request.post(`${ready.url}/api/pages`, { data: { title: 'Vitrine' } })).json();
  const blocks = [
    { id: 'b-m', type: 'menu', props: { menuId }, layout: at(1) },
    { id: 'b-l', type: 'login', props: {}, layout: at(2) },
  ];
  const saved = await (await admin.request.put(`${ready.url}/api/pages/${page._id}`, { data: { version: page.version, slug: page.slug, draft: { title: 'Vitrine', layout: { sections: [{ id: 's-1', blocks }] } } } })).json();
  await admin.request.post(`${ready.url}/api/pages/${page._id}/publish`, { data: { version: saved.version } });

  const ctx = await browser.newContext({ viewport: { width: 1200, height: 800 } });
  const visitor = await ctx.newPage();
  const errors: string[] = [];
  visitor.on('pageerror', (e) => errors.push(e.message));
  await visitor.goto(`${ready.url}/vitrine`);
  const nav = visitor.getByRole('navigation', { name: 'Navigation' });
  await expect(nav.getByRole('link', { name: 'Réservé' })).toHaveCount(0);

  // Panneau : ouvert au survol, groupé par sous-catégorie.
  await expect(nav.getByRole('link', { name: 'Tarte aux pommes' })).toBeHidden();
  await nav.getByRole('link', { name: 'Recettes' }).hover();
  await expect(nav.getByRole('link', { name: 'Desserts' })).toBeVisible();
  await expect(nav.getByRole('link', { name: 'Tarte aux pommes' })).toBeVisible();
  await visitor.screenshot({ path: 'test-results/menu-panneau.png' });
  // Le pointeur peut descendre jusqu'aux liens sans que le panneau se ferme.
  await nav.getByRole('link', { name: 'Tarte aux pommes' }).hover();
  await expect(nav.getByRole('link', { name: 'Tarte aux pommes' })).toBeVisible();
  await visitor.mouse.move(600, 700);

  // Liste déroulante à deux étages, au clavier.
  const audit = nav.getByRole('link', { name: 'Audit' });
  await expect(audit).toBeHidden();
  await nav.getByRole('button', { name: 'Sous-menu Services' }).press('Enter');
  await nav.getByRole('button', { name: 'Sous-menu Conseil' }).press('Enter');
  await expect(audit).toBeInViewport({ ratio: 1 });
  await visitor.screenshot({ path: 'test-results/menu-deroulant.png' });
  await visitor.keyboard.press('Escape');
  await expect(audit).toBeHidden();

  // Mobile : tout est déplié sous le bouton Menu.
  await visitor.setViewportSize({ width: 390, height: 800 });
  await visitor.reload();
  await visitor.getByRole('main').getByRole('button', { name: 'Menu', exact: true }).click();
  await expect(audit).toBeVisible();
  await expect(nav.getByRole('link', { name: 'Tarte aux pommes' })).toBeVisible();
  await visitor.screenshot({ path: 'test-results/menu-mobile.png', fullPage: true });
  await visitor.setViewportSize({ width: 1200, height: 800 });

  // Connexion depuis le bloc : retour sur la même page, menu complété.
  await visitor.reload();
  const form = visitor.locator('.ol-login-form');
  await form.getByLabel('Courriel').fill('admin@test.ca');
  await form.getByLabel('Mot de passe').fill(PASSWORD);
  await form.getByRole('button', { name: 'Se connecter' }).click();
  await expect(visitor).toHaveURL(`${ready.url}/vitrine`);
  await expect(visitor.getByText('Bonjour Ada')).toBeVisible();
  await expect(nav.getByRole('link', { name: 'Réservé' })).toBeVisible();
  await visitor.screenshot({ path: 'test-results/connecte.png' });

  await visitor.goto(`${ready.url}/categories/recettes`);
  await expect(visitor.getByRole('heading', { name: 'Recettes' })).toBeVisible();
  await expect(visitor.getByRole('heading', { name: 'Tarte aux pommes' })).toBeVisible();
  await ctx.close();
  expect(errors).toEqual([]);
  expect(problems).toEqual([]);
});
