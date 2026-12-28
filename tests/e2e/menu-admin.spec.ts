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
