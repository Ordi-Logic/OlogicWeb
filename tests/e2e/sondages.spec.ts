import { expect, test } from './fixtures';

// Serveur à part : les votes ont leur propre limite de débit.
test.use({ isolate: 'sondages' });

test('sondage : création, bloc, vote et résultats', async ({ admin, ready, browser, problems }) => {
  await admin.goto(`${ready.url}/admin/sondages`);
  await admin.getByRole('button', { name: 'Nouveau sondage' }).click();
  await admin.getByLabel('Titre', { exact: true }).fill('Sortie d’été');
  await admin.getByRole('button', { name: 'Choix unique' }).click();
  await admin.getByLabel('Libellé').fill('Quel jour?');
  await admin.getByLabel('Options, une par ligne').fill('Samedi\nDimanche');
  await admin.getByRole('button', { name: 'Choix multiples' }).click();
  await admin.getByLabel('Libellé').last().fill('Comment aider?');
  await admin.getByLabel('Qui peut voter').selectOption('public');
  await admin.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(admin.getByText('Sondage enregistré')).toBeVisible();
  await admin.screenshot({ path: 'test-results/sondage-fiche.png', fullPage: true });
  const id = admin.url().split('/').pop()!;

  const page = await (await admin.request.post(`${ready.url}/api/pages`, { data: { title: 'Vote', slug: 'vote' } })).json();
  page.draft.layout = { sections: [{ id: 's', blocks: [{ id: 'v', type: 'poll', props: { pollId: id }, layout: { desktop: { col: 1, span: 8, row: 1, rowSpan: 1 } } }] }] };
  const saved = await (await admin.request.put(`${ready.url}/api/pages/${page._id}`, { data: { version: page.version, slug: page.slug, draft: page.draft } })).json();
  expect((await admin.request.post(`${ready.url}/api/pages/${page._id}/publish`, { data: { version: saved.version } })).ok()).toBe(true);

  // Le bloc paraît dans l'éditeur et se règle dans le panneau.
  await admin.goto(`${ready.url}/admin/pages/${page._id}`);
  await admin.frameLocator('iframe').getByRole('heading', { name: 'Sortie d’été' }).click();
  await expect(admin.getByLabel('Sondage à afficher')).toHaveValue(id);
  await expect(admin.frameLocator('iframe').getByText('Quel jour?')).toBeVisible();
  await admin.screenshot({ path: 'test-results/sondage-editeur.png' });

  const context = await browser.newContext();
  const visitor = await context.newPage();
  await visitor.goto(`${ready.url}/vote`);
  await visitor.getByLabel('Samedi').check();
  await visitor.getByLabel('Option 1').check();
  await visitor.screenshot({ path: 'test-results/sondage-vote.png' });
  await visitor.getByRole('button', { name: 'Voter' }).click();
  await expect(visitor.getByText('Merci d\'avoir voté.')).toBeVisible();
  await expect(visitor.getByText('100 % (1)').first()).toBeVisible();
  await visitor.screenshot({ path: 'test-results/sondage-resultats.png' });
  await context.close();

  await admin.goto(`${ready.url}/admin/sondages/${id}/resultats`);
  await expect(admin.getByRole('row', { name: 'Samedi 1 100 %' })).toBeVisible();
  await admin.screenshot({ path: 'test-results/sondage-admin.png' });
  expect(problems).toEqual([]);
});
