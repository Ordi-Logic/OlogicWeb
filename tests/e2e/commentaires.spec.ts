import { expect, test } from './fixtures';

// Serveur à part : les commentaires ont leur propre limite de débit.
test.use({ isolate: 'commentaires' });

test('commentaire : réglage, envoi d’un visiteur et approbation', async ({ admin, ready, browser, problems }) => {
  await admin.goto(`${ready.url}/admin/reglages#visiteurs`);
  await admin.getByLabel('Commentaires sous les articles').selectOption('all');
  await admin.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await expect(admin.getByText('Réglages enregistrés')).toBeVisible();

  expect((await admin.request.post(`${ready.url}/api/posts`, { data: { title: 'Portes ouvertes', slug: 'portes-ouvertes', status: 'published' } })).ok()).toBe(true);

  const context = await browser.newContext();
  const visitor = await context.newPage();
  await visitor.goto(`${ready.url}/articles/portes-ouvertes`);
  await visitor.getByLabel('Nom', { exact: true }).fill('Béatrice');
  await visitor.getByLabel('Courriel').fill('bea@test.ca');
  await visitor.getByLabel('Commentaire', { exact: true }).fill('J’y serai!\nAvec deux amis.');
  await visitor.getByRole('button', { name: 'Envoyer' }).click();
  await expect(visitor.getByText('Merci! Votre commentaire paraîtra après approbation.')).toBeVisible();

  await admin.goto(`${ready.url}/admin/commentaires`);
  await expect(admin.getByText('Avec deux amis.')).toBeVisible();
  await admin.screenshot({ path: 'test-results/commentaires-admin.png' });
  await admin.getByRole('button', { name: 'Approuver' }).click();
  await expect(admin.getByRole('button', { name: 'Approuver' })).toHaveCount(0);

  await visitor.reload();
  await expect(visitor.getByText('Avec deux amis.')).toBeVisible();
  await visitor.screenshot({ path: 'test-results/commentaires-site.png', fullPage: true });
  await context.close();
  expect(problems).toEqual([]);
});
