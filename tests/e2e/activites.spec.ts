import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, test } from './fixtures';

// Serveur à part : les inscriptions ont leur propre limite de débit.
test.use({ isolate: 'activites' });

test('activité : création, agenda, inscription et annulation', async ({ admin, ready, browser, problems }) => {
  await admin.goto(`${ready.url}/admin/activites`);
  await admin.getByRole('button', { name: 'Nouvelle activité' }).click();
  await admin.getByLabel('Titre').fill('Camp d’automne');
  await admin.getByLabel('Date', { exact: true }).fill('2030-10-05');
  await admin.getByLabel('Nombre de places').fill('2');
  await admin.getByLabel('Qui peut s’inscrire').selectOption('public');
  await admin.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(admin.getByText('Activité enregistrée')).toBeVisible();

  await admin.getByRole('button', { name: 'Répéter' }).click();
  const dialog = admin.getByRole('dialog');
  await dialog.getByLabel('Jusqu’au (inclus)').fill('2030-10-26');
  await dialog.getByRole('checkbox', { name: '19 octobre 2030' }).uncheck();
  await dialog.getByRole('button', { name: 'Créer les activités (2)' }).click();
  await expect(admin.getByText('Activités créées : 2')).toBeVisible();
  const copies = (await (await admin.request.get(`${ready.url}/api/activities`)).json()) as { _id: string; date: string }[];
  expect(copies.map((a) => a.date).sort()).toEqual(['2030-10-05', '2030-10-12', '2030-10-26']);
  // La suite du test porte sur la première seulement.
  for (const a of copies) if (a.date !== '2030-10-05') await admin.request.delete(`${ready.url}/api/activities/${a._id}`);

  const page = await (await admin.request.post(`${ready.url}/api/pages`, { data: { title: 'Agenda', slug: 'agenda' } })).json();
  page.draft.layout = { sections: [{ id: 's', blocks: [{ id: 'e', type: 'events', props: { source: 'activities' }, layout: { desktop: { col: 1, span: 12, row: 1, rowSpan: 1 } } }] }] };
  const saved = await (await admin.request.put(`${ready.url}/api/pages/${page._id}`, { data: { version: page.version, slug: page.slug, draft: page.draft } })).json();
  expect((await admin.request.post(`${ready.url}/api/pages/${page._id}/publish`, { data: { version: saved.version } })).ok()).toBe(true);

  const context = await browser.newContext();
  const visitor = await context.newPage();
  await visitor.goto(`${ready.url}/agenda`);
  await visitor.getByRole('link', { name: 'S’inscrire : Camp d’automne' }).click();
  await visitor.getByLabel('Nom').fill('Zoé');
  await visitor.getByLabel('Courriel').fill('zoe@test.ca');
  await visitor.getByRole('button', { name: 'S’inscrire' }).click();
  await expect(visitor.getByText('Inscription enregistrée.')).toBeVisible();
  await context.close();

  // Une personne connectée s'inscrit, puis annule.
  await admin.goto(`${ready.url}/agenda`);
  await admin.getByRole('link', { name: 'S’inscrire : Camp d’automne' }).click();
  await admin.getByRole('button', { name: 'S’inscrire' }).click();
  await expect(admin.getByText('Vous êtes inscrit à cette activité.')).toBeVisible();
  await expect(admin.getByText('Complet', { exact: true })).toBeVisible();
  await admin.getByRole('button', { name: 'Annuler mon inscription' }).click();
  await expect(admin.locator('.ol-fiche-facts div').filter({ hasText: 'Places disponibles' }).locator('dd')).toHaveText('1');

  await admin.goto(`${ready.url}/admin/activites`);
  await admin.getByRole('link', { name: 'Inscriptions', exact: true }).last().click();
  await expect(admin.getByRole('cell', { name: 'zoe@test.ca' })).toBeVisible();
  await admin.screenshot({ path: 'test-results/inscriptions.png' });

  await admin.goto(`${ready.url}/admin/courriels`);
  await expect(admin.getByText('Envoi impossible : il faut un serveur SMTP')).toBeVisible();
  await expect(admin.getByRole('button', { name: 'Envoyer', exact: true })).toBeDisabled();
  await admin.screenshot({ path: 'test-results/courriels.png' });
  await admin.goto(`${ready.url}/agenda`);
  await admin.screenshot({ path: 'test-results/agenda.png' });
  expect(problems).toEqual([]);
});

test('bloc Activité et calendrier : inscription dans la page et changement de mois', async ({ admin, ready, browser, problems }) => {
  const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toLocaleDateString('sv');
  // Le gala est trois mois plus loin : le mois « +2 » reste vide, quel que soit le jour où le test tourne.
  const now = new Date();
  const later = new Date(now.getFullYear(), now.getMonth() + 3, 15).toLocaleDateString('sv');
  for (const [title, date] of [['Randonnée', inDays(1)], ['Gala', later]])
    expect((await admin.request.post(`${ready.url}/api/activities`, { data: { title, date, access: 'public', category: 'Loisirs', description: 'Venez nombreux.' } })).ok()).toBe(true);
  const block = (id: string, type: string, row: number, props: object) => ({ id, type, props, layout: { desktop: { col: 1, span: 12, row, rowSpan: 1 } } });
  const page = await (await admin.request.post(`${ready.url}/api/pages`, { data: { title: 'Vitrine', slug: 'vitrine' } })).json();
  page.draft.layout = { sections: [{ id: 's', blocks: [
    block('f', 'activity', 1, { format: 'form', category: 'Loisirs' }),
    block('b', 'activity', 2, { format: 'banner', category: 'Loisirs' }),
    block('c', 'activity', 3, { format: 'compact', category: 'Loisirs' }),
    block('k', 'events', 4, { source: 'activities', view: 'calendar', category: 'Loisirs' }),
    block('g', 'events', 5, { source: 'activities', view: 'cards', category: 'Loisirs' }),
    block('m', 'events', 6, { source: 'activities', view: 'compact', category: 'Loisirs' }),
  ] }] };
  const saved = await (await admin.request.put(`${ready.url}/api/pages/${page._id}`, { data: { version: page.version, slug: page.slug, draft: page.draft } })).json();
  expect((await admin.request.post(`${ready.url}/api/pages/${page._id}/publish`, { data: { version: saved.version } })).ok()).toBe(true);

  const context = await browser.newContext();
  const visitor = await context.newPage();
  await visitor.goto(`${ready.url}/vitrine`);
  const calendar = visitor.locator('.ol-cal');
  await expect(calendar.locator('table:visible')).toHaveCount(1);
  const first = await calendar.locator('table:visible caption').textContent();
  await expect(calendar.getByRole('button', { name: 'Mois précédent' })).toBeDisabled();
  await calendar.getByRole('button', { name: 'Mois suivant' }).click();
  await expect(calendar.locator('table:visible caption')).not.toHaveText(first!);
  await calendar.getByRole('button', { name: 'Mois précédent' }).click();
  await expect(calendar.locator('table:visible caption')).toHaveText(first!);

  const form = visitor.locator('.ol-activity-form');
  await form.getByLabel('Nom', { exact: true }).fill('Léa');
  await form.getByLabel('Courriel').fill('lea@test.ca');
  await form.getByRole('button', { name: 'S’inscrire' }).click();
  await expect(form.getByText('Inscription enregistrée.')).toBeVisible();
  await visitor.screenshot({ path: 'test-results/bloc-activite.png', fullPage: true });
  await visitor.setViewportSize({ width: 390, height: 844 });
  await expect(calendar.locator('thead:visible')).toHaveCount(0);
  await visitor.screenshot({ path: 'test-results/bloc-activite-mobile.png', fullPage: true });
  for (let n = 0; n < 2; n++) await calendar.getByRole('button', { name: 'Mois suivant' }).click();
  await expect(calendar.getByRole('cell', { name: 'Rien ce mois-ci.' })).toBeVisible();
  await context.close();

  // Dans l'éditeur, un seul mois et les choix tirés des activités.
  await admin.goto(`${ready.url}/admin/pages/${page._id}`);
  const canvas = admin.frameLocator('iframe[title="Aperçu du site"]');
  await expect(canvas.locator('.ol-cal table:visible')).toHaveCount(1);
  await expect(canvas.locator('.ol-cal-controls')).toBeHidden();
  await canvas.locator('.ol-activity-banner').click({ position: { x: 5, y: 5 } });
  await expect(admin.getByLabel('Catégorie').locator('option')).toHaveText(['Toutes', 'Loisirs']);
  await admin.getByLabel('Activité affichée').selectOption('chosen');
  await expect(admin.getByLabel('Activité', { exact: true }).locator('option', { hasText: 'Gala' })).toHaveCount(1);
  await admin.screenshot({ path: 'test-results/bloc-activite-editeur.png' });
  expect(problems).toEqual([]);
});

test('présences : à la porte sur téléphone, puis rapport', async ({ admin, ready, problems }) => {
  const today = new Date().toLocaleDateString('sv');
  const activity = (await (await admin.request.post(`${ready.url}/api/activities`, { data: { title: 'Souper', date: today, access: 'public', maxPersons: 4 } })).json()) as { _id: string };
  expect((await admin.request.post(`${ready.url}/activite/${activity._id}`, { form: { persons: '3' } })).ok()).toBe(true);
  await admin.setViewportSize({ width: 390, height: 844 });
  await admin.goto(`${ready.url}/activite/${activity._id}`);
  await expect(admin.getByRole('img', { name: 'Code QR d’entrée' })).toBeVisible();

  await admin.goto(`${ready.url}/admin/presences`);
  await admin.getByRole('link', { name: 'Souper' }).click();
  await admin.getByRole('button', { name: 'Une personne' }).click();
  await expect(admin.getByText('Présents : 1 sur 3')).toBeVisible();
  await admin.getByRole('button', { name: 'Tous présents (3)' }).click();
  await expect(admin.getByText('Présents : 3 sur 3')).toBeVisible();
  await admin.getByText('Ajouter une personne sans inscription').click();
  await admin.getByLabel('Nom', { exact: true }).fill('Zoé');
  await admin.getByRole('button', { name: 'Ajouter comme présent' }).click();
  await expect(admin.getByText('4 présents, 3 inscrits')).toBeVisible();
  await admin.screenshot({ path: 'test-results/presences.png', fullPage: true });

  await admin.setViewportSize({ width: 1280, height: 800 });
  await admin.goto(`${ready.url}/admin/rapports-presence`);
  await admin.getByRole('button', { name: 'Souper' }).click();
  await expect(admin.getByRole('cell', { name: 'Zoé' })).toBeVisible();
  await admin.screenshot({ path: 'test-results/rapport-presence.png', fullPage: true });
  expect(problems).toEqual([]);
});

test('agenda Google : import, ouverture des inscriptions et inscription', async ({ admin, ready, problems }) => {
  const feed = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'BEGIN:VEVENT', 'UID:e2e', `DTSTART;VALUE=DATE:${new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10).replaceAll('-', '')}`, 'SUMMARY:Corvée au parc', 'END:VEVENT', 'END:VCALENDAR', ''].join('\r\n');
  const server = createServer((_req, res) => res.end(feed));
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  try {
    await admin.goto(`${ready.url}/admin/reglages#connexions`);
    await admin.getByLabel('Adresse secrète au format iCal').fill(`http://127.0.0.1:${(server.address() as AddressInfo).port}/a.ics`);
    await admin.getByRole('button', { name: 'Connecter', exact: true }).click();
    await expect(admin.getByText('Créées : 1 · modifiées : 0 · retirées : 0')).toBeVisible();
    await admin.getByRole('heading', { name: 'Google Agenda' }).locator('..').screenshot({ path: 'test-results/google-reglages.png' });

    await admin.goto(`${ready.url}/admin/activites`);
    const row = admin.getByRole('listitem').filter({ hasText: 'Corvée au parc' });
    await expect(row).toContainText('Google Agenda');
    await row.getByLabel('Inscriptions ouvertes').check();
    await expect(row.getByLabel('Inscriptions ouvertes')).toBeChecked();
    await admin.screenshot({ path: 'test-results/google-activites.png' });

    await row.getByRole('link', { name: 'Corvée au parc' }).click();
    await expect(admin.getByLabel('Titre')).toBeDisabled();
    await expect(admin.getByRole('button', { name: 'Répéter' })).toHaveCount(0);
    await admin.screenshot({ path: 'test-results/google-fiche.png' });

    const id = admin.url().split('/').pop();
    await admin.goto(`${ready.url}/activite/${id}`);
    await admin.getByRole('button', { name: 'S’inscrire' }).click();
    await expect(admin.getByText('Vous êtes inscrit à cette activité.')).toBeVisible();
    expect(problems).toEqual([]);
  } finally {
    server.close();
  }
});
