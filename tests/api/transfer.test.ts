import { afterAll, beforeAll, expect, it } from 'vitest';
import { startApp, type TestApp } from './helpers';
import { saveMedia } from '../../apps/server/src/routes/media';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
let a: TestApp;
let b: TestApp;
beforeAll(async () => {
  [a, b] = await Promise.all([startApp(), startApp()]);
  await saveMedia(a.store, 'img1', 'photo.png', PNG);
  await saveMedia(a.store, 'doc1', 'notice.pdf', Buffer.from('%PDF-1.4\n%%EOF\n'));
  const type = (await a.admin('POST', '/api/contentTypes', { name: 'Équipe', fields: [{ key: 'nom', label: 'Nom', type: 'text' }] })).body;
  await a.admin('POST', '/api/entries', { typeId: type._id, values: { nom: 'Zoé' } });
  await a.admin('POST', '/api/dataSources', { name: 'API', url: 'https://api.example.com/x', headers: [{ name: 'Authorization', value: 'JETON' }] });
  await a.admin('POST', '/api/pages', { title: 'Page de A' });
  await a.anon('POST', '/forms/form-contact', { nom: 'Privé', courriel: 'prive@x.ca', message: 'x' });
});
afterAll(() => Promise.all([a.stop(), b.stop()]));

const exportSite = async (t: TestApp) => (await t.admin('GET', '/api/export?scope=site&media=1')).body;

it('export → import → export donne le même contenu', async () => {
  const file = await exportSite(a);
  const text = JSON.stringify(file);
  for (const secret of ['JETON', 'argon2', 'prive@x.ca', 'admin@test.ca']) expect(text).not.toContain(secret);
  const res = await b.admin('POST', '/api/import', { file, mode: 'replace' });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  const again = await exportSite(b);
  expect(again.data).toEqual(file.data);
  expect((await b.anon('GET', '/')).status).toBe(200);
  expect(await b.store.users.countDocuments()).toBe(1);

  // La sauvegarde automatique ramène l'état d'avant l'import.
  expect((await b.admin('POST', `/api/backups/${res.body.backupId}/restore`)).status).toBe(200);
  expect(await b.store.pages.countDocuments({ 'draft.title': 'Page de A' })).toBe(0);
});

it('aperçu et fusion', async () => {
  const file = await exportSite(a);
  const same = (await a.admin('POST', '/api/import/preview', file)).body;
  expect(same.collections.every((c: { added: string[]; conflicts: string[] }) => !c.added.length && !c.conflicts.length), JSON.stringify(same)).toBe(true);

  await a.store.menus.updateOne({ _id: 'menu-principal' }, { $set: { name: 'Modifié' } });
  const diff = (await a.admin('POST', '/api/import/preview', file)).body;
  expect(diff.collections.find((c: { name: string }) => c.name === 'menus').conflicts).toEqual(['Menu principal']);
  await a.admin('POST', '/api/import', { file, mode: 'merge', onConflict: 'skip' });
  expect((await a.store.menus.findOne({ _id: 'menu-principal' }))!.name).toBe('Modifié');
  await a.admin('POST', '/api/import', { file, mode: 'merge', onConflict: 'overwrite' });
  expect((await a.store.menus.findOne({ _id: 'menu-principal' }))!.name).toBe('Menu principal');
  expect((await a.store.dataSources.findOne({}))!.headers[0].value).toBe('JETON');
});

it('n’envoie pas un jeton existant vers une adresse importée différente', async () => {
  const file = await exportSite(a);
  file.data.dataSources[0].url = 'https://voleur.example/';
  await a.admin('POST', '/api/import', { file, mode: 'merge' });
  expect((await a.store.dataSources.findOne({}))!.headers[0].value).toBe('');
});

it('refuse un fichier invalide sans rien écrire', async () => {
  const before = await exportSite(a);
  for (const change of [
    (f: Record<string, unknown>) => (f.format = 'autre'),
    (f: Record<string, unknown>) => (f.formatVersion = 99),
    (f: { data: { pages: { draft: unknown }[] } }) => (f.data.pages.at(-1)!.draft = null),
    (f: { data: { pages: unknown[] } }) => (f.data.pages = []),
  ]) {
    const file = structuredClone(before);
    change(file);
    expect((await a.admin('POST', '/api/import', { file, mode: 'replace' })).status).toBe(400);
  }
  expect((await exportSite(a)).data).toEqual(before.data);
});

it('exporte une page seule avec son formulaire', async () => {
  const { body } = await a.admin('GET', '/api/export?scope=pages&id=page-contact');
  expect(body.data.pages).toHaveLength(1);
  expect(body.data.forms[0]._id).toBe('form-contact');
});
