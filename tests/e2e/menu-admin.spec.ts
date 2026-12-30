import { PASSWORD, expect, test } from './fixtures';

// Serveur à part : d'autres parcours changent la langue ou la sécurité du compte partagé.
test.use({ isolate: 'menu-admin' });

test('menu latéral : seul Contenu est ouvert, et le choix est gardé', async ({ page, ready }) => {
  await page.request.post(`${ready.url}/api/auth/login`, { data: { email: 'admin@test.ca', password: PASSWORD } });
  await page.goto(`${ready.url}/admin/`);
  const menu = page.getByRole('navigation', { name: 'Administration' });
  const group = (name: string) => menu.getByRole('button', { name, exact: true });
  await expect(group('Contenu')).toHaveAttribute('aria-expanded', 'true');
  for (const name of ['Apparence', 'Données', 'Système']) await expect(group(name)).toHaveAttribute('aria-expanded', 'false');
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

  // Sur un écran étroit, le menu complet revient au-dessus du contenu.
  await page.setViewportSize({ width: 700, height: 900 });
  await expect(menu.getByRole('button', { name: 'Contenu', exact: true })).toBeVisible();
  await page.setViewportSize({ width: 1500, height: 900 });

  await menu.getByRole('button', { name: 'Agrandir le menu' }).click();
  expect(await width()).toBe(272);
  await handle.dblclick();
  expect(await width()).toBe(232);
});
