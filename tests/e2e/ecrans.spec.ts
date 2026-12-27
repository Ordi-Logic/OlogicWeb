import { expect, test } from './fixtures';

test('tous les écrans s’ouvrent sans erreur', async ({ admin, ready, problems }) => {
  for (const [path, heading] of [
    ['pages', 'Pages'], ['articles', 'Articles'], ['articles/nouveau', 'Nouvel article'], ['medias', 'Médias'], ['menus', 'Menus'], ['corbeille', 'Corbeille'], ['formulaires', 'Formulaires'], ['formulaires/form-contact', 'Contact'],
    ['themes', 'Thèmes'], ['themes/theme-entreprise', 'Entreprise'], ['modeles', 'Modèles de page'], ['collections', 'Collections'], ['api', 'API externes'], ['base/pages', 'Base de données'],
    ['reglages', 'Réglages'], ['utilisateurs', 'Utilisateurs'], ['transfert', 'Import et export'], ['compte', 'Mon compte'],
  ]) {
    await admin.goto(`${ready.url}/admin/${path}`);
    await expect(admin.getByRole('heading', { level: 1, name: heading, exact: true }), path).toBeVisible();
    await admin.waitForLoadState('networkidle');
    if (process.env.SHOTS) await admin.screenshot({ path: `${process.env.SHOTS}/admin-${path.replace('/', '-')}.png` });
  }
  expect(problems).toEqual([]);
});
