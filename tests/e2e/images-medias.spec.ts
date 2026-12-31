import { expect, test } from './fixtures';

test.use({ isolate: 'images-medias' });

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

test('les médias montrent où un fichier sert, et le site agrandit les images', async ({ admin, ready, problems }) => {
  const upload = async (name: string) => {
    const res = await admin.request.post(`${ready.url}/api/media`, { multipart: { file: { name, mimeType: 'image/png', buffer: PNG } } });
    expect(res.ok(), await res.text()).toBe(true);
    return ((await res.json()) as { url: string }[])[0].url;
  };
  const [first, second] = [await upload('un.png'), await upload('deux.png')];
  await upload('seule.png');

  const page = await (await admin.request.post(`${ready.url}/api/pages`, { data: { title: 'Galerie', slug: 'galerie' } })).json();
  const images = [{ src: first, alt: 'Première', caption: 'Au matin' }, { src: second, alt: 'Deuxième', caption: '' }];
  const block = { id: 'b1', type: 'image', props: { images, zoom: true }, layout: { desktop: { col: 1, span: 12, row: 1, rowSpan: 1 } } };
  const saved = await (await admin.request.put(`${ready.url}/api/pages/${page._id}`, { data: { version: page.version, slug: 'galerie', draft: { ...page.draft, layout: { sections: [{ id: 's1', blocks: [block] }] } } } })).json();
  expect((await admin.request.post(`${ready.url}/api/pages/${page._id}/publish`, { data: { version: saved.version } })).ok()).toBe(true);

  await admin.goto(`${ready.url}/admin/medias`);
  const tile = (name: string) => admin.locator('figure', { hasText: name });
  await expect(tile('seule.png').getByText('Inutilisé')).toBeVisible();
  await tile('un.png').getByRole('button', { name: 'Utilisé : 1' }).click();
  await expect(admin.getByRole('dialog').getByRole('link', { name: 'Galerie' })).toBeVisible();
  await admin.getByRole('dialog').getByRole('button', { name: 'Fermer' }).click();
  await admin.getByRole('button', { name: 'Supprimer un.png' }).click();
  await expect(admin.getByRole('dialog')).toContainText('Page : Galerie');
  await admin.getByRole('dialog').getByRole('button', { name: 'Annuler' }).click();
  await admin.getByLabel('Inutilisés seulement').check();
  await expect(admin.locator('figure')).toHaveCount(1);
  await admin.getByLabel('Inutilisés seulement').uncheck();

  const chooser = admin.waitForEvent('filechooser');
  await admin.getByRole('button', { name: 'Remplacer un.png' }).click();
  await (await chooser).setFiles({ name: 'neuf.png', mimeType: 'image/png', buffer: PNG });
  await expect(admin.getByRole('dialog')).toContainText('Page : Galerie');
  await admin.getByRole('dialog').getByRole('button', { name: 'Remplacer' }).click();
  await expect(admin.getByText('Fichier remplacé')).toBeVisible();
  await expect(tile('un.png').locator('img')).toHaveAttribute('src', /un\.png\?v=1$/);

  await admin.goto(`${ready.url}/galerie`);
  await admin.getByRole('link', { name: 'Première' }).click();
  const box = admin.getByRole('dialog', { name: 'Image agrandie' });
  await expect(box.getByRole('img', { name: 'Première' })).toBeVisible();
  await expect(box).toContainText('Au matin');
  await admin.keyboard.press('ArrowRight');
  await expect(box.getByRole('img', { name: 'Deuxième' })).toBeVisible();
  await box.getByRole('button', { name: 'Image suivante' }).click();
  await expect(box.getByRole('img', { name: 'Première' })).toBeVisible();
  await admin.keyboard.press('Escape');
  await expect(box).toHaveCount(0);
  await expect(admin).toHaveURL(/galerie$/);
  expect(problems).toEqual([]);
});

test('une image copiée se colle dans les médias sans passer par un fichier', async ({ admin, ready, problems }) => {
  await admin.goto(`${ready.url}/admin/medias`);
  await expect(admin.getByText('collez une image copiée')).toBeVisible();
  // Ce que le navigateur transmet après une capture d'écran : un fichier en mémoire nommé « image.png ».
  await admin.evaluate((base64) => {
    const data = new DataTransfer();
    data.items.add(new File([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], 'image.png', { type: 'image/png' }));
    window.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, cancelable: true }));
  }, PNG.toString('base64'));
  await expect(admin.locator('figure', { hasText: /image-collee-[\d-]+\.png/ })).toBeVisible();
  expect(problems).toEqual([]);
});

test('les médias se renomment et se classent dans des dossiers', async ({ admin, ready, problems }) => {
  const res = await admin.request.post(`${ready.url}/api/media`, { multipart: { file: { name: 'brut.png', mimeType: 'image/png', buffer: PNG } } });
  expect(res.ok()).toBe(true);
  await admin.goto(`${ready.url}/admin/medias`);

  await admin.getByRole('button', { name: 'Renommer brut.png' }).click();
  await admin.getByRole('dialog').getByLabel('Nouveau nom').fill('Affiche');
  await admin.getByRole('dialog').getByRole('button', { name: 'Renommer' }).click();
  await expect(admin.locator('figure', { hasText: 'Affiche.png' })).toBeVisible();

  await admin.getByRole('button', { name: 'Nouveau dossier' }).click();
  await admin.getByRole('dialog').getByLabel('Nom du dossier').fill('Affiches');
  await admin.getByRole('dialog').getByRole('button', { name: 'Créer' }).click();
  await admin.getByRole('button', { name: /^Tous/ }).click();
  await admin.getByLabel('Sélectionner Affiche.png').check();
  await admin.getByRole('combobox', { name: 'Déplacer vers' }).selectOption({ label: 'Affiches' });
  await expect(admin.getByText('Fichiers déplacés : 1')).toBeVisible();
  await admin.getByRole('button', { name: /^Affiches/ }).click();
  await expect(admin.locator('figure')).toHaveCount(1);
  expect(problems).toEqual([]);
});
