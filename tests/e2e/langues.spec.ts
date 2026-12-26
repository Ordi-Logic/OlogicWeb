import { expect, test } from './fixtures';

test.use({ isolate: 'langues' });

test('administration en anglais, page traduite et sélecteur de langue', async ({ admin, ready, problems }) => {
  const post = async (path: string, data: object = {}) => {
    const res = await admin.request.post(`${ready.url}${path}`, { data });
    expect(res.ok(), await res.text()).toBe(true);
    return res.json();
  };
  const made = await post('/api/pages', { title: 'Nos ateliers', slug: 'ateliers' });
  const layout = { sections: [{ id: 's1', template: '12', blocks: [{ id: 'b1', type: 'language', props: {}, layout: { desktop: { col: 1, row: 1, span: 12, rowSpan: 1 } } }] }] };
  const put = await admin.request.put(`${ready.url}/api/pages/${made._id}`, { data: { version: made.version, slug: 'ateliers', draft: { ...made.draft, layout } } });
  expect(put.ok(), await put.text()).toBe(true);
  await post(`/api/pages/${made._id}/publish`, { version: (await put.json()).version });

  // La langue choisie par la personne s'applique à toute l'administration.
  await admin.goto(`${ready.url}/admin/compte`);
  await admin.getByLabel('Langue').selectOption('en');
  await expect(admin.getByRole('heading', { name: 'My account' })).toBeVisible();

  await admin.goto(`${ready.url}/admin/reglages`);
  await admin.getByLabel('Bilingual site').check();
  await admin.getByRole('button', { name: 'Save', exact: true }).first().click();
  await expect(admin.getByText('Settings saved')).toBeVisible();

  await admin.goto(`${ready.url}/admin/pages`);
  await admin.getByRole('row', { name: /Nos ateliers/ }).getByRole('button', { name: 'Create the translation' }).click();
  await expect(admin.getByRole('link', { name: 'View the original' })).toBeVisible();
  await expect(admin.locator('.editor-title')).toHaveText('Nos ateliers');
  await expect(admin.frameLocator('iframe').locator('[data-block]')).toHaveCount(1);
  await admin.getByRole('button', { name: 'Publish' }).click();
  await expect(admin.getByText('Page published')).toBeVisible();

  await admin.goto(`${ready.url}/ateliers`);
  await admin.getByRole('link', { name: 'English' }).click();
  await expect(admin).toHaveURL(`${ready.url}/en/ateliers`);
  await expect(admin.locator('html')).toHaveAttribute('lang', 'en');
  await admin.getByRole('link', { name: 'Français' }).click();
  await expect(admin).toHaveURL(`${ready.url}/ateliers`);
  expect(problems).toEqual([]);
});
