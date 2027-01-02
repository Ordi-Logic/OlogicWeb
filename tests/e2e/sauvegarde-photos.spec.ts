import { expect, test } from './fixtures';

test.use({ isolate: 'sauvegarde-photos' });

test('bandeau de sauvegarde et nettoyage des photos', async ({ admin, ready, problems }) => {
  // Sans BACKUP_DIR : un rappel, qu'on peut masquer pour de bon.
  const hint = admin.getByText('Aucune copie complète automatique n’est configurée.');
  await expect(hint).toBeVisible();
  await admin.getByRole('button', { name: 'Masquer', exact: true }).click();
  await admin.reload();
  await expect(admin.getByRole('heading', { name: 'Que voulez-vous faire?' })).toBeVisible();
  await expect(hint).toHaveCount(0);

  await admin.route('**/api/full-backup', (route) => route.fulfill({ json: { enabled: true, everyHours: 24, count: 1, lastAt: '2026-01-01T00:00:00.000Z', error: 'Disque plein', problem: 'failed' } }));
  await admin.reload();
  await expect(admin.getByRole('alert')).toContainText('La copie complète automatique a échoué : Disque plein');
  await admin.unroute('**/api/full-backup');

  await admin.goto(`${ready.url}/admin/medias`);
  await admin.getByRole('button', { name: 'Nettoyer les photos' }).click();
  await expect(admin.getByRole('dialog')).toContainText('gardez vos originaux ailleurs');
  await admin.getByRole('dialog').getByRole('button', { name: 'Nettoyer', exact: true }).click();
  await expect(admin.getByText('Aucune photo à nettoyer')).toBeVisible();

  await admin.goto(`${ready.url}/admin/reglages#visiteurs`);
  await expect(admin.getByLabel('Retirer la position GPS et les métadonnées des photos téléversées')).toBeChecked();
  expect(problems).toEqual([]);
});
