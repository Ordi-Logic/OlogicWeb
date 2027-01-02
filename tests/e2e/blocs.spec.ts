import { expect, test } from './fixtures';

test.use({ isolate: 'blocs' });

test('jauge, compte à rebours, commanditaires et chronologie', async ({ admin, ready, browser, problems }) => {
  const blocks = [
    ['jauge', 'goal', { title: 'Campagne de financement', current: 6200, target: 10000, buttonLabel: 'Contribuer', buttonHref: '/' }],
    ['rebours', 'countdown', { title: 'Revue annuelle', date: '2099-05-20', time: '19:30', place: 'Salle communautaire' }],
    ['partenaires', 'sponsors', { items: [{ name: 'Quincaillerie Roy', level: 'gold' }, { name: 'Café du coin', level: 'bronze' }] }],
    ['histoire', 'timeline', { items: [{ date: '1985', title: 'Fondation', text: 'Les débuts.' }, { date: '2004', title: 'Nouveau local' }] }],
  ] as const;
  const page = await (await admin.request.post(`${ready.url}/api/pages`, { data: { title: 'Vitrine', slug: 'vitrine' } })).json();
  page.draft.layout = { sections: [{ id: 's', blocks: blocks.map(([id, type, props], row) => ({ id, type, props, layout: { desktop: { col: 1, span: 12, row: row + 1, rowSpan: 1 } } })) }] };
  const res = await admin.request.put(`${ready.url}/api/pages/${page._id}`, { data: { version: page.version, slug: page.slug, draft: page.draft } });
  expect(res.ok(), await res.text()).toBe(true);
  const saved = await res.json();
  expect((await admin.request.post(`${ready.url}/api/pages/${page._id}/publish`, { data: { version: saved.version } })).ok()).toBe(true);

  // Le niveau d'une commandite se choisit dans le panneau.
  await admin.goto(`${ready.url}/admin/pages/${page._id}`);
  await admin.frameLocator('iframe').getByText('Quincaillerie Roy').click();
  // Les commanditaires sont repliés : on en déplie un à la fois.
  const sponsor = (name: string) => admin.locator('details.fold > summary', { hasText: name });
  await sponsor('Quincaillerie Roy').click();
  await expect(admin.getByLabel('Niveau', { exact: true })).toHaveValue('gold');
  await sponsor('Café du coin').click();
  await expect(admin.locator('details.fold[open]')).toHaveCount(1);
  await admin.getByLabel('Niveau', { exact: true }).selectOption('silver');
  await expect(admin.frameLocator('iframe').getByRole('heading', { name: 'Argent' })).toBeVisible();
  await admin.screenshot({ path: 'test-results/blocs-editeur.png' });

  const visitor = await browser.newPage();
  visitor.on('pageerror', (e) => problems.push(e.message));
  await visitor.goto(`${ready.url}/vitrine`);
  await expect(visitor.locator('.ol-countdown-time')).toHaveText(/^\d+ jours \d+ h \d+ min$/);
  await expect(visitor.getByText('62 %')).toBeVisible();
  await expect(visitor.getByRole('heading', { name: 'Fondation' })).toBeVisible();
  await visitor.screenshot({ path: 'test-results/blocs-site.png', fullPage: true });
  await visitor.setViewportSize({ width: 390, height: 844 });
  await visitor.screenshot({ path: 'test-results/blocs-mobile.png', fullPage: true });
  expect(await visitor.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await visitor.close();
  expect(problems).toEqual([]);
});

test('recherche dans la palette et masquage selon l’écran', async ({ admin, ready, browser, problems }) => {
  const page = await (await admin.request.post(`${ready.url}/api/pages`, { data: { title: 'Écrans', slug: 'masquage' } })).json();
  await admin.goto(`${ready.url}/admin/pages/${page._id}`);
  const palette = admin.locator('.palette');
  await palette.getByLabel('Rechercher un bloc').fill('SEPARAT');
  await expect(palette.locator('.palette-item[data-type]')).toHaveCount(1);
  await palette.getByLabel('Rechercher un bloc').fill('zzz');
  await expect(palette.getByText('Aucun bloc trouvé.')).toBeVisible();
  await palette.getByLabel('Rechercher un bloc').fill('titre');
  await palette.locator('.palette-item[data-type="title"]').click();

  await admin.getByRole('tab', { name: 'Disposition' }).click();
  await admin.getByLabel('Masquer sur mobile').check();
  const block = admin.frameLocator('iframe').locator('[data-block]');
  await expect(block).not.toHaveAttribute('data-hidden', 'true');
  await admin.getByRole('button', { name: 'Mobile' }).click();
  await expect(block).toHaveAttribute('data-hidden', 'true');
  await expect(block).toBeVisible();
  await admin.screenshot({ path: 'test-results/blocs-masquage.png' });
  await admin.getByRole('button', { name: 'Publier' }).click();
  await expect(admin.getByText('Page publiée')).toBeVisible();

  const visitor = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  visitor.on('pageerror', (e) => problems.push(e.message));
  await visitor.goto(`${ready.url}/masquage`);
  await expect(visitor.getByRole('heading', { name: 'Nouveau titre' })).toBeVisible();
  await visitor.setViewportSize({ width: 390, height: 844 });
  await expect(visitor.getByRole('heading', { name: 'Nouveau titre' })).toBeHidden();
  await visitor.close();
  expect(problems).toEqual([]);
});
