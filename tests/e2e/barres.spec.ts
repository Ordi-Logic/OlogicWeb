import { expect, test } from './fixtures';

// Serveur à part : les barres latérales changent toutes les pages.
test.use({ isolate: 'barres' });

test('barres latérales et menu vertical en sections', async ({ admin, ready, problems, browser }) => {
  const api = admin.request;
  const get = async (path: string) => (await api.get(`${ready.url}/api/${path}`)).json();
  const at = (row: number) => ({ desktop: { col: 1, span: 12, row, rowSpan: 1 } });
  const publish = async (id: string, change: object) => {
    const page = await get(`pages/${id}`);
    const saved = await api.put(`${ready.url}/api/pages/${id}`, { data: { version: page.version, slug: page.slug, draft: { ...page.draft, ...change } } });
    expect(saved.ok(), await saved.text()).toBe(true);
    const res = await api.post(`${ready.url}/api/pages/${id}/publish`, { data: { version: (await saved.json()).version } });
    expect(res.ok(), await res.text()).toBe(true);
  };
  const menu = await get('menus/menu-principal');
  menu.items.push({ id: 'aide', label: 'Ressources', children: [{ id: 'r1', label: 'Guide', href: '/services' }, { id: 'r2', label: 'Questions', href: '/contact' }] });
  expect((await api.put(`${ready.url}/api/menus/menu-principal`, { data: menu })).ok()).toBe(true);
  await publish('zone-barre-gauche', { layout: { sections: [{ id: 'g', blocks: [{ id: 'gm', type: 'menu', props: { menuId: 'menu-principal', orientation: 'vertical', submenu: 'sections', showAccount: true }, layout: at(1) }] }] } });
  await publish('page-accueil', { layout: { sections: [{ id: 'a', blocks: [{ id: 'h', type: 'hero', props: { text: 'Pleine largeur', fullWidth: true }, layout: at(1) }] }] } });

  // L'administration liste les quatre zones et ouvre une barre à sa largeur.
  await admin.goto(`${ready.url}/admin/pages`);
  await expect(admin.getByText('Barre droite')).toBeVisible();
  await admin.goto(`${ready.url}/admin/pages/zone-barre-gauche`);
  await expect(admin.getByText('Largeur : 260 px')).toBeVisible();
  await expect(admin.frameLocator('iframe').locator('.ol-sidebar-left .ol-menu')).toBeVisible();
  await admin.screenshot({ path: 'test-results/barres-editeur.png' });

  const open = async (width: number, javaScriptEnabled = true) => {
    const ctx = await browser.newContext({ viewport: { width, height: 800 }, javaScriptEnabled });
    const p = await ctx.newPage();
    p.on('pageerror', (e) => problems.push(e.message));
    await p.goto(`${ready.url}/`);
    return { ctx, p };
  };
  const overflow = (p: typeof admin) => p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

  const { ctx, p } = await open(1280);
  const bar = p.locator('.ol-sidebar-left');
  const main = p.locator('main');
  const widthOf = async () => Math.round((await bar.boundingBox())!.width);
  expect(await widthOf()).toBe(260);
  expect((await main.boundingBox())!.x).toBeGreaterThanOrEqual(260);
  expect(await overflow(p)).toBe(0);
  // La bannière pleine largeur s'arrête à la barre.
  expect((await p.locator('.ol-hero').boundingBox())!.x).toBeGreaterThanOrEqual(260);
  // Sections : le titre précède ses liens; le compte est sous le dernier lien et son menu s'ouvre vers le haut.
  const account = bar.locator('.ol-account > summary');
  expect((await account.boundingBox())!.y).toBeGreaterThan((await bar.getByRole('link', { name: 'Questions' }).boundingBox())!.y);
  await account.click();
  const panel = bar.locator('.ol-account > div');
  await expect(panel).toBeVisible();
  expect((await panel.boundingBox())!.y).toBeLessThan((await account.boundingBox())!.y);
  await p.screenshot({ path: 'test-results/barres-ordinateur.png' });
  await p.keyboard.press('Escape');

  // Largeur au clavier puis à la souris, et repli : tout survit au rechargement.
  const handle = p.getByRole('separator', { name: 'Largeur de la barre gauche' });
  await handle.focus();
  await p.keyboard.press('Shift+ArrowRight');
  expect(await widthOf()).toBe(300);
  const box = (await handle.boundingBox())!;
  await p.mouse.move(box.x + box.width / 2, 300);
  await p.mouse.down();
  await p.mouse.move(box.x + box.width / 2 + 60, 300);
  await p.mouse.up();
  expect(await widthOf()).toBe(360);
  await p.reload();
  expect(await widthOf()).toBe(360);
  const toggle = bar.getByRole('button', { name: 'Barre latérale gauche' });
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await p.reload();
  expect(await widthOf()).toBeLessThan(60);
  await expect(bar.locator('.ol-menu')).toBeHidden();
  await toggle.click();
  await handle.dblclick();
  expect(await widthOf()).toBe(260);
  await ctx.close();

  // Mobile : un tiroir fermé, qu'Échap referme.
  const small = await open(390);
  const drawer = small.p.locator('.ol-sidebar-left');
  await expect(drawer.locator('.ol-menu')).toBeHidden();
  expect(await overflow(small.p)).toBe(0);
  const button = drawer.getByRole('button', { name: 'Barre latérale gauche' });
  await button.click();
  await expect(drawer.getByRole('link', { name: 'Questions' })).toBeInViewport();
  await small.p.waitForTimeout(300);
  await small.p.screenshot({ path: 'test-results/barres-mobile.png' });
  await drawer.locator('.ol-account > summary').click();
  await expect(drawer.locator('.ol-account > div')).toBeInViewport();
  // Échap ferme d'abord le menu du compte, puis le tiroir.
  await small.p.keyboard.press('Escape');
  await expect(drawer.locator('.ol-account > div')).toBeHidden();
  await expect(drawer.locator('.ol-menu')).toBeVisible();
  await small.p.keyboard.press('Escape');
  await expect(drawer.locator('.ol-menu')).toBeHidden();
  await expect(button).toBeFocused();
  await small.ctx.close();

  // Sans script : la barre est empilée sous le contenu.
  const plain = await open(1280, false);
  const content = (await plain.p.locator('main').boundingBox())!;
  expect((await plain.p.locator('.ol-sidebar-left').boundingBox())!.y).toBeGreaterThanOrEqual(content.y + content.height - 1);
  await plain.ctx.close();
});
