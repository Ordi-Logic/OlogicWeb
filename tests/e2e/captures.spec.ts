import { expect, PASSWORD, test } from './fixtures';

test('captures visuelles', async ({ admin, ready }) => {
  test.skip(!process.env.SHOTS, 'Sur demande : SHOTS=dossier');
  const shot = (name: string, fullPage = false) => admin.screenshot({ path: `${process.env.SHOTS}/${name}.png`, fullPage });
  await admin.goto(`${ready.url}/admin/pages/page-accueil`);
  await admin.frameLocator('iframe').locator('.ol-b-paragraph').first().click();
  await admin.waitForTimeout(400);
  await shot('editeur');
  await admin.getByRole('button', { name: 'Mobile' }).click();
  await admin.getByRole('tab', { name: 'Style' }).click();
  await admin.waitForTimeout(400);
  await shot('editeur-mobile');
  for (const theme of ['entreprise', 'blog', 'portfolio', 'boutique', 'association', 'techno', 'circuit', 'cadet-air']) {
    await admin.request.post(`${ready.url}/api/theme-library/theme-${theme}`, { data: {} });
    await admin.request.put(`${ready.url}/api/settings`, { data: { activeThemeId: `theme-${theme}` } });
    await admin.goto(ready.url);
    await admin.waitForLoadState('networkidle');
    await shot(`site-${theme}`, true);
  }
  for (const t of ['entreprise', 'portfolio', 'a-propos']) {
    const { _id } = await (await admin.request.post(`${ready.url}/api/pages`, { data: { title: t, templateId: `modele-${t}` } })).json();
    await admin.goto(`${ready.url}/api/pages/${_id}/preview`);
    await admin.waitForLoadState('networkidle');
    await shot(`modele-${t}`, true);
  }
  await admin.request.put(`${ready.url}/api/settings`, { data: { activeThemeId: 'theme-circuit' } });
  await admin.context().clearCookies();
  await admin.goto(`${ready.url}/admin/`);
  await admin.getByRole('button', { name: 'Se connecter' }).waitFor();
  await shot('connexion');
  await admin.setViewportSize({ width: 390, height: 800 });
  await shot('mobile-connexion');
  for (const p of ['', 'services', 'contact']) {
    await admin.goto(`${ready.url}/${p}`);
    await shot(`mobile-circuit-${p || 'accueil'}`, true);
  }
  await admin.setViewportSize({ width: 1500, height: 900 });
  for (const p of ['services', 'blog', 'contact']) {
    await admin.goto(`${ready.url}/${p}`);
    await admin.waitForLoadState('networkidle');
    await shot(`circuit-${p}`, true);
  }
  await admin.request.post(`${ready.url}/api/auth/login`, { data: { email: 'admin@test.ca', password: PASSWORD } });
  await admin.setViewportSize({ width: 390, height: 800 });
  for (const p of ['', 'services', 'blog', 'contact', 'admin/pages']) {
    await admin.goto(`${ready.url}/${p}`);
    await admin.waitForLoadState('networkidle');
    expect(await admin.evaluate(() => document.documentElement.scrollWidth), p).toBeLessThanOrEqual(390);
    await shot(`mobile-${p.replace('/', '-') || 'accueil'}`, true);
  }
});
