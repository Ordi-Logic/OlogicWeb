import { expect, test } from './fixtures';

// Serveur à part : la limite de connexions par minute est déjà presque atteinte ailleurs.
test.use({ isolate: 'recherche' });

test('recherche du site, sans JavaScript', async ({ admin, ready, browser }) => {
  const api = async (method: 'post' | 'put', path: string, data: object) => {
    const res = await admin.request[method](`${ready.url}/api/${path}`, { data });
    expect(res.ok(), await res.text()).toBe(true);
    return res.json();
  };
  const page = await api('post', 'pages', { title: 'Guide des essences' });
  const block = (id: string, type: string, row: number, props: object) => ({ id, type, props, layout: { desktop: { col: 1, span: 12, row, rowSpan: 1 } } });
  const blocks = [block('r', 'search', 1, {}), block('t', 'title', 2, { text: 'Le palissandre' })];
  const saved = await api('put', `pages/${page._id}`, { version: page.version, slug: page.slug, draft: { ...page.draft, layout: { sections: [{ id: 's1', blocks }] } } });
  await api('post', `pages/${page._id}/publish`, { version: saved.version });

  const ctx = await browser.newContext({ javaScriptEnabled: false });
  const visitor = await ctx.newPage();
  await visitor.goto(`${ready.url}/${page.slug}`);
  await visitor.getByRole('searchbox').fill('palissandre');
  await visitor.getByRole('button', { name: 'Rechercher' }).click();
  await expect(visitor.getByRole('status')).toHaveText('1 résultat pour « palissandre »');
  await visitor.getByRole('link', { name: 'Guide des essences' }).click();
  await expect(visitor.getByRole('heading', { name: 'Le palissandre' })).toBeVisible();
  await ctx.close();
});
