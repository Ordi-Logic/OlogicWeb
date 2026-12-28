import { expect, test } from './fixtures';

test.use({ isolate: 'versions-articles' });

test('reprend une version sans changer l’article en ligne avant la mise à jour', async ({ admin, ready }) => {
  const block = { id: 'p', type: 'paragraph', props: { html: '<p>Premier texte</p>' }, layout: { desktop: { col: 1, row: 1, span: 12, rowSpan: 1 } } };
  const post = await (await admin.request.post(`${ready.url}/api/posts`, { data: { title: 'Premier titre', slug: 'versions', status: 'published', layout: { sections: [{ id: 's', blocks: [block] }] } } })).json();
  const next = { ...post, title: 'Second titre', layout: { sections: [{ id: 's', blocks: [{ ...block, props: { html: '<p>Second texte</p>' } }] }] } };
  await admin.request.put(`${ready.url}/api/posts/${post._id}`, { data: next });

  await admin.goto(`${ready.url}/admin/articles/${post._id}`);
  const title = admin.getByLabel('Titre', { exact: true });
  await expect(title).toHaveValue('Second titre');
  await admin.getByRole('button', { name: 'Versions' }).click();
  // La plus récente d'abord.
  await admin.getByRole('dialog').getByRole('button', { name: 'Reprendre' }).nth(1).click();
  await expect(title).toHaveValue('Premier titre');
  await expect(admin.getByText('Premier texte')).toBeVisible();

  const online = async () => (await admin.request.get(`${ready.url}/articles/versions`)).text();
  expect(await online()).toContain('Second texte');
  await admin.getByRole('button', { name: 'Mettre à jour' }).click();
  await expect(admin.getByText('Article publié')).toBeVisible();
  expect(await online()).toContain('Premier texte');
});
