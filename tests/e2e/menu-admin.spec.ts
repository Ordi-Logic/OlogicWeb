import { PASSWORD, expect, test } from './fixtures';

// Serveur à part : d'autres parcours changent la langue ou la sécurité du compte partagé.
test.use({ isolate: 'menu-admin' });

test('menu latéral : seul Contenu est ouvert, et le choix est gardé', async ({ page, ready }) => {
  await page.request.post(`${ready.url}/api/auth/login`, { data: { email: 'admin@test.ca', password: PASSWORD } });
  await page.goto(`${ready.url}/admin/`);
  const menu = page.getByRole('navigation', { name: 'Administration' });
  const group = (name: string) => menu.getByRole('button', { name, exact: true });
  // Au départ, les écrans avancés sont cachés.
  await expect(group('Données')).toHaveCount(0);
  await menu.getByRole('button', { name: 'Tout afficher' }).click();
  await expect(group('Contenu')).toHaveAttribute('aria-expanded', 'true');
  for (const name of ['Activités', 'Boutique', 'Apparence', 'Données', 'Système']) await expect(group(name)).toHaveAttribute('aria-expanded', 'false');
  await expect(menu.getByRole('link', { name: 'Réglages' })).toBeHidden();

  await group('Système').click();
  await group('Contenu').click();
  await page.reload();
  await expect(menu.getByRole('link', { name: 'Réglages' })).toBeVisible();
  await expect(menu.getByRole('link', { name: 'Articles' })).toBeHidden();

  // La catégorie de l'écran affiché s'ouvre d'office.
  await page.goto(`${ready.url}/admin/themes`);
  await expect(group('Apparence')).toHaveAttribute('aria-expanded', 'true');
});

test('menu latéral : redimensionnable et réductible en barre d\'icônes', async ({ page, ready }) => {
  await page.request.post(`${ready.url}/api/auth/login`, { data: { email: 'admin@test.ca', password: PASSWORD } });
  await page.goto(`${ready.url}/admin/`);
  const menu = page.getByRole('navigation', { name: 'Administration' });
  const width = async () => Math.round((await menu.boundingBox())!.width);
  const handle = page.getByRole('separator', { name: 'Largeur du menu' });

  await handle.focus();
  await page.keyboard.press('Shift+ArrowRight');
  expect(await width()).toBe(272);

  await menu.getByRole('button', { name: 'Réduire le menu' }).click();
  await page.reload();
  expect(await width()).toBe(64);
  await expect(handle).toHaveCount(0);
  // Toutes les catégories restent accessibles par leur icône.
  await menu.getByRole('link', { name: 'Réglages', exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/reglages$/);

  // Sur un écran étroit, le menu complet revient, replié sous le bouton « Menu ».
  await page.setViewportSize({ width: 700, height: 900 });
  await menu.getByRole('button', { name: 'Menu', exact: true }).click();
  await expect(menu.getByRole('button', { name: 'Contenu', exact: true })).toBeVisible();
  await page.setViewportSize({ width: 1500, height: 900 });

  await menu.getByRole('button', { name: 'Agrandir le menu' }).click();
  expect(await width()).toBe(272);
  await handle.dblclick();
  expect(await width()).toBe(232);
});

test('menu sur mobile : replié sous une barre, refermé par un choix ou Échap', async ({ page, ready }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.request.post(`${ready.url}/api/auth/login`, { data: { email: 'admin@test.ca', password: PASSWORD } });
  await page.goto(`${ready.url}/admin/`);
  const menu = page.getByRole('navigation', { name: 'Administration' });
  const burger = menu.getByRole('button', { name: 'Menu', exact: true });
  const link = menu.getByRole('link', { name: 'Articles' });
  await expect(link).toBeHidden();
  expect((await menu.boundingBox())!.height).toBeLessThan(80);

  await burger.click();
  await expect(burger).toHaveAttribute('aria-expanded', 'true');
  await link.click();
  await expect(page).toHaveURL(/\/admin\/articles$/);
  await expect(link).toBeHidden();

  // Choisir l'écran déjà affiché referme aussi le menu.
  await burger.click();
  await link.click();
  await expect(link).toBeHidden();

  await burger.click();
  await page.keyboard.press('Escape');
  await expect(link).toBeHidden();

  // La barre reste en haut pendant le défilement.
  await page.evaluate(() => { document.querySelector('main')!.style.minHeight = '3000px'; scrollTo(0, 1500); });
  await expect(burger).toBeInViewport();
});

test('tableau de bord, premiers pas et affichage simple', async ({ page, ready }) => {
  await page.request.post(`${ready.url}/api/auth/login`, { data: { email: 'admin@test.ca', password: PASSWORD } });
  await page.goto(`${ready.url}/admin/`);
  const menu = page.getByRole('navigation', { name: 'Administration' });
  await expect(page.getByRole('heading', { name: 'Que voulez-vous faire?' })).toBeVisible();
  await expect(page.getByRole('link', { name: /Personnaliser la page d’accueil/ })).toBeVisible();
  await expect(page.getByText('0 étape(s) sur 5 terminée(s).')).toBeVisible();

  // Un écran avancé ouvert par son adresse paraît dans le menu, puis disparaît quand on le quitte.
  await page.goto(`${ready.url}/admin/redirections`);
  await menu.getByRole('button', { name: 'Système', exact: true }).waitFor();
  await expect(menu.getByRole('link', { name: 'Redirections' })).toBeVisible();
  await menu.getByRole('link', { name: 'Tableau de bord' }).click();
  await expect(menu.getByRole('link', { name: 'Redirections' })).toHaveCount(0);

  await page.getByRole('button', { name: 'Masquer cette liste' }).click();
  await expect(page.getByRole('heading', { name: 'Pour bien démarrer' })).toHaveCount(0);
  await page.getByRole('link', { name: /Écrire un article/ }).click();
  await expect(page).toHaveURL(/\/admin\/articles\/nouveau$/);
});

test('« Buy me a coffee » : affiché en Community, masqué avec le Pro', async ({ page, ready }) => {
  await page.request.post(`${ready.url}/api/auth/login`, { data: { email: 'admin@test.ca', password: PASSWORD } });
  const coffee = page.getByRole('link', { name: 'Buy me a coffee' });
  await page.goto(`${ready.url}/admin/`);
  await expect(coffee).toBeVisible();
  for (const edition of ['pro', 'grace']) {
    await page.route('**/api/license', (route) => route.fulfill({ json: { enforced: true, edition, reason: null, features: [] } }));
    const answered = page.waitForResponse('**/api/license');
    await page.reload();
    await answered;
    await expect(page.getByRole('link', { name: 'Articles' })).toBeVisible();
    await expect(coffee).toHaveCount(0);
  }
});
