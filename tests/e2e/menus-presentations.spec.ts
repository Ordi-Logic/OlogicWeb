import { expect, test } from './fixtures';

test.use({ isolate: 'presentations' });

test('présentations des sous-menus, accordéon, volet et ouverture au clic', async ({ admin, ready, problems, browser }) => {
  const api = admin.request;
  const image = '/assets/demo/collines.svg';
  const leaf = (id: string, label: string, extra: object = {}) => ({ id, label, href: `/${id}`, ...extra });
  const item = (id: string, label: string, display: string) => ({
    id, label, display, href: display === 'cards' ? '' : `/${id}`, description: `Tout sur ${label}`,
    children: [
      leaf(`${id}-1`, `${label} un`, { image, description: 'Première entrée', children: [leaf(`${id}-1a`, `${label} détail un`, { description: 'Un détail' }), leaf(`${id}-1b`, `${label} détail deux`)] }),
      leaf(`${id}-2`, `${label} deux`, { image, description: 'Deuxième entrée', children: [leaf(`${id}-2a`, `${label} autre`)] }),
      leaf(`${id}-3`, `${label} trois`, { description: 'Sans image ni sous-liens' }),
    ],
  });
  const items = [item('l', 'Liste', 'list'), item('m', 'Méga', 'mega'), item('c', 'Cartes', 'cards'), item('o', 'Onglets', 'tabs')];
  const menu = await (await api.post(`${ready.url}/api/menus`, { data: { name: 'Essai' } })).json();
  expect((await api.put(`${ready.url}/api/menus/${menu._id}`, { data: { ...menu, name: 'Essai', items } })).ok()).toBe(true);

  const at = (row: number) => ({ desktop: { col: 1, span: 12, row, rowSpan: 1 } });
  const publish = async (title: string, props: object) => {
    const page = await (await api.post(`${ready.url}/api/pages`, { data: { title } })).json();
    const blocks = [{ id: 'b-m', type: 'menu', props: { menuId: menu._id, ...props }, layout: at(1) }];
    const saved = await (await api.put(`${ready.url}/api/pages/${page._id}`, { data: { version: page.version, slug: page.slug, draft: { title, layout: { sections: [{ id: 's-1', blocks }] } } } })).json();
    expect((await api.post(`${ready.url}/api/pages/${page._id}/publish`, { data: { version: saved.version } })).ok()).toBe(true);
  };
  await publish('Barre', { showSiteName: true });
  await publish('Habillage', { openOn: 'click', align: 'center', linkStyle: 'pill', dropBackground: 'primary', dropFrame: 'accent' });
  await publish('Accordeon', { orientation: 'vertical', submenu: 'accordion' });
  await publish('Volet', { orientation: 'vertical', submenu: 'flyout' });

  const ctx = await browser.newContext({ viewport: { width: 1200, height: 800 } });
  const visitor = await ctx.newPage();
  const errors: string[] = [];
  visitor.on('pageerror', (e) => errors.push(e.message));
  const nav = visitor.getByRole('main').getByRole('navigation', { name: 'Essai' });
  const link = (name: string) => nav.getByRole('link', { name, exact: true });
  const shot = (name: string) => visitor.screenshot({ path: `test-results/menu-${name}.png` });
  const away = () => visitor.mouse.move(600, 790);
  /** Déplace le pointeur pas à pas jusqu'au lien : le sous-menu doit rester ouvert en chemin. */
  const glide = async (name: string) => {
    const box = (await link(name).boundingBox())!;
    await visitor.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 20 });
  };

  await visitor.goto(`${ready.url}/barre`);
  await link('Liste').hover();
  await expect(nav.getByText('Première entrée').first()).toBeVisible();
  await shot('liste');

  // Méga menu : toute la largeur de la barre, et on peut y descendre.
  await link('Méga').hover();
  await expect(link('Méga détail un')).toBeVisible();
  const bar = (await visitor.getByRole('main').locator('.ol-menu').boundingBox())!;
  const mega = (await nav.locator('li.ol-mega > ul').boundingBox())!;
  expect(Math.abs(mega.width - bar.width)).toBeLessThan(2);
  await shot('mega');
  // D'abord droit vers le bas, à travers l'espace sous le lien, puis vers la colonne.
  const top = (await link('Méga').boundingBox())!;
  await visitor.mouse.move(top.x + top.width / 2, mega.y + 20, { steps: 20 });
  await glide('Méga détail deux');
  await expect(link('Méga détail deux')).toBeVisible();
  await away();

  // Un libellé sans adresse qui ouvre un sous-menu montre la main, comme un lien.
  await expect(nav.getByText('Cartes', { exact: true })).toHaveCSS('cursor', 'pointer');
  await nav.getByText('Cartes', { exact: true }).hover();
  await expect(nav.locator('li.ol-tiles img').first()).toBeVisible();
  await expect(link('Cartes détail un')).toBeInViewport();
  await shot('cartes');
  await away();

  // Onglets : le premier est actif, le survol et le clavier changent de volet.
  await link('Onglets').hover();
  await expect(link('Onglets détail un')).toBeVisible();
  await expect(link('Onglets autre')).toBeHidden();
  await shot('onglets');
  await link('Onglets deux').hover();
  await expect(link('Onglets autre')).toBeVisible();
  await expect(link('Onglets détail un')).toBeHidden();
  // À l'horizontale jusqu'au volet : en diagonale, on passerait par l'onglet voisin, qui prendrait la place.
  const tab = (await link('Onglets deux').boundingBox())!;
  const target = (await link('Onglets autre').boundingBox())!;
  await visitor.mouse.move(target.x + target.width / 2, tab.y + tab.height / 2, { steps: 20 });
  await glide('Onglets autre');
  await expect(link('Onglets autre')).toBeVisible();
  await away();
  await nav.getByRole('button', { name: 'Sous-menu Onglets', exact: true }).press('Enter');
  await nav.getByRole('button', { name: 'Sous-menu Onglets deux' }).press('Enter');
  await expect(link('Onglets autre')).toBeVisible();
  await visitor.keyboard.press('Escape');
  await expect(link('Onglets autre')).toBeHidden();

  // Au clic : le survol n'ouvre rien, le chevron ouvre, un clic ailleurs referme.
  await visitor.goto(`${ready.url}/habillage`);
  await link('Liste').hover();
  await expect(link('Liste un')).toBeHidden();
  await nav.getByRole('button', { name: 'Sous-menu Liste', exact: true }).click();
  await expect(link('Liste un')).toBeVisible();
  await shot('habillage');
  await visitor.mouse.click(600, 790);
  await expect(link('Liste un')).toBeHidden();
  await nav.getByRole('button', { name: 'Sous-menu Onglets', exact: true }).click();
  await expect(link('Onglets détail un')).toBeVisible();
  await shot('habillage-onglets');

  await visitor.mouse.click(600, 790);
  await nav.getByText('Cartes', { exact: true }).click();
  await expect(link('Cartes un')).toBeVisible();

  await visitor.goto(`${ready.url}/accordeon`);
  await expect(link('Liste un')).toBeHidden();
  await nav.getByRole('button', { name: 'Sous-menu Liste', exact: true }).click();
  await expect(link('Liste un')).toBeVisible();
  await visitor.mouse.click(600, 790);
  await expect(link('Liste un')).toBeVisible();
  await shot('accordeon');
  await nav.getByText('Cartes', { exact: true }).click();
  await expect(link('Cartes un')).toBeVisible();

  await visitor.goto(`${ready.url}/volet`);
  await link('Liste').hover();
  await expect(link('Liste un')).toBeVisible();
  const parent = (await link('Liste').boundingBox())!;
  expect((await link('Liste un').boundingBox())!.x).toBeGreaterThan(parent.x);
  await shot('volet');

  // Mobile : la barre retombe sur la liste dépliée; l'accordéon garde ses chevrons.
  await visitor.setViewportSize({ width: 390, height: 800 });
  await visitor.goto(`${ready.url}/barre`);
  await visitor.getByRole('main').getByRole('button', { name: 'Menu', exact: true }).click();
  await expect(link('Onglets autre')).toBeVisible();
  await expect(nav.locator('img').first()).toBeHidden();
  expect(await visitor.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await visitor.screenshot({ path: 'test-results/menu-presentations-mobile.png', fullPage: true });
  await visitor.goto(`${ready.url}/accordeon`);
  await visitor.getByRole('main').getByRole('button', { name: 'Menu', exact: true }).click();
  await expect(link('Liste un')).toBeHidden();
  await nav.getByRole('button', { name: 'Sous-menu Liste', exact: true }).click();
  await expect(link('Liste un')).toBeVisible();

  await ctx.close();
  expect(errors).toEqual([]);
  expect(problems).toEqual([]);
});
