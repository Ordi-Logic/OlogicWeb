import { expect, test } from './fixtures';

test.use({ isolate: 'verification' });

test('la vérification du site liste les problèmes et mène à leur correction', async ({ admin, ready, problems }) => {
  await admin.request.post(`${ready.url}/api/menus`, { data: { name: 'À corriger', items: [{ id: 'm1', label: 'Ancienne page', href: '/pas-la' }] } });
  await admin.getByRole('link', { name: 'Vérification' }).click();
  const broken = admin.getByRole('region', { name: 'Liens brisés' });
  await expect(broken.getByText('/pas-la')).toBeVisible();
  if (process.env.CAPTURE) await admin.screenshot({ path: process.env.CAPTURE });
  await broken.getByRole('link', { name: 'À corriger' }).click();
  await expect(admin.getByLabel('Nom du menu')).toHaveValue('À corriger');
  expect(problems).toEqual([]);
});
