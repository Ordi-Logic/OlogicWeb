import { expect, test } from './fixtures';

test.use({ isolate: 'menu-bouton' });

test('bouton menu : écrans où il apparaît et position', async ({ admin, ready, problems, browser }) => {
  const api = admin.request;
  const leaf = (id: string, label: string, extra: object = {}) => ({ id, label, href: `/${id}`, ...extra });
  const item = (id: string, label: string, display: string) => ({
    id, label, display, href: `/${id}`, description: `Tout sur ${label}`,
    children: [
      leaf(`${id}-1`, `${label} un`, { children: [leaf(`${id}-1a`, `${label} détail un`)] }),
      leaf(`${id}-2`, `${label} deux`, { children: [leaf(`${id}-2a`, `${label} autre`)] }),
    ],
  });
  const menu = await (await api.post(`${ready.url}/api/menus`, { data: { name: 'Essai' } })).json();
  const items = [item('m', 'Méga', 'mega'), item('o', 'Onglets', 'tabs')];
  expect((await api.put(`${ready.url}/api/menus/${menu._id}`, { data: { ...menu, items } })).ok()).toBe(true);

  const publish = async (title: string, props: object) => {
    const page = await (await api.post(`${ready.url}/api/pages`, { data: { title } })).json();
    const blocks = [{ id: 'b-m', type: 'menu', props: { menuId: menu._id, ...props }, layout: { desktop: { col: 1, span: 12, row: 1, rowSpan: 1 } } }];
    const saved = await (await api.put(`${ready.url}/api/pages/${page._id}`, { data: { version: page.version, slug: page.slug, draft: { title, layout: { sections: [{ id: 's-1', blocks }] } } } })).json();
    expect((await api.post(`${ready.url}/api/pages/${page._id}/publish`, { data: { version: saved.version } })).ok()).toBe(true);
  };
  const full = { showSiteName: true, showCart: true, showAccount: true };
  await publish('Mobile', {});
  await publish('Tablette', { collapseOn: 'tablet', togglePosition: 'right' });
  await publish('Toujours', { collapseOn: 'always', togglePosition: 'right', ...full });
  await publish('Gauche', { collapseOn: 'always', togglePosition: 'left', ...full });
  await publish('Vertical', { orientation: 'vertical', collapseOn: 'always', togglePosition: 'right', showAccount: true });

  const ctx = await browser.newContext();
  const visitor = await ctx.newPage();
  const errors: string[] = [];
  visitor.on('pageerror', (e) => errors.push(e.message));
  const main = visitor.getByRole('main');
  const button = main.getByRole('button', { name: 'Menu', exact: true });
  const link = (name: string) => main.getByRole('link', { name, exact: true });
  const open = async (slug: string, width: number) => {
    await visitor.setViewportSize({ width, height: 800 });
    await visitor.goto(`${ready.url}/${slug}`);
  };
  const box = async (selector: string) => (await main.locator(selector).boundingBox())!;

  for (const [slug, shown] of [['mobile', [false, false, true]], ['tablette', [false, true, true]], ['toujours', [true, true, true]]] as const) {
    for (const [i, width] of [1280, 800, 400].entries()) {
      await open(slug, width);
      await expect(button, `${slug} ${width}`).toBeVisible({ visible: shown[i] });
      await expect(link('Méga'), `${slug} ${width}`).toBeVisible({ visible: !shown[i] });
    }
  }

  // L'icône seule, sans encadré.
  await expect(button).toHaveCSS('border-top-width', '0px');

  // Replié sur grand écran : tout est empilé dans la page, comme sur mobile.
  for (const [slug, width] of [['toujours', 1280], ['tablette', 800]] as const) {
    await open(slug, width);
    await button.click();
    await expect(link('Méga détail un')).toBeVisible();
    await expect(link('Onglets autre')).toBeVisible();
    await link('Onglets').hover();
    for (const list of await main.locator('.ol-menu nav ul ul').all()) await expect(list).toHaveCSS('position', 'static');
    await expect(main.locator('li.ol-tabs > ul')).not.toHaveAttribute('style', /min-height/);
    await visitor.screenshot({ path: `test-results/menu-bouton-${slug}.png`, fullPage: true });
  }

  // Sans repli à cette largeur, le méga menu et les onglets restent flottants.
  await open('tablette', 1280);
  await link('Méga').hover();
  await expect(main.locator('li.ol-mega > ul')).toHaveCSS('position', 'absolute');

  for (const width of [1280, 400]) {
    for (const slug of ['toujours', 'vertical']) {
      await open(slug, width);
      const bar = await box('.ol-menu');
      for (const opened of [false, true]) {
        if (opened) await button.click();
        const toggle = await box('.ol-menu-toggle');
        expect(Math.abs(toggle.x + toggle.width - (bar.x + bar.width)), `${slug} ${width} ${opened}`).toBeLessThan(2);
      }
      await visitor.screenshot({ path: `test-results/menu-bouton-droite-${slug}-${width}.png` });
    }
    await open('gauche', width);
    const bar = await box('.ol-menu');
    const toggle = await box('.ol-menu-toggle');
    const brand = await box('.ol-brand');
    expect(Math.abs(toggle.x - bar.x)).toBeLessThan(2);
    expect(brand.x).toBeGreaterThan(toggle.x);
    expect(brand.x - (toggle.x + toggle.width)).toBeLessThan(24);
    const account = await box('.ol-account');
    expect(Math.abs(account.x + account.width - (bar.x + bar.width))).toBeLessThan(2);
    await visitor.screenshot({ path: `test-results/menu-bouton-gauche-${width}.png` });
  }
  // Sans logo ni nom, « à droite » l'emporte aussi.
  await open('tablette', 400);
  const bar = await box('.ol-menu');
  const toggle = await box('.ol-menu-toggle');
  expect(Math.abs(toggle.x + toggle.width - (bar.x + bar.width))).toBeLessThan(2);

  await ctx.close();
  expect(errors).toEqual([]);
  expect(problems).toEqual([]);
});
