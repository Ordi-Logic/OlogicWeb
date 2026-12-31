import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { MediaItem } from '../../packages/shared/src';
import { saveMedia } from '../../apps/server/src/routes/media';
import { startApp, type TestApp } from './helpers';

let t: TestApp;
beforeAll(async () => {
  t = await startApp();
  await saveMedia(t.store, 'photo', 'photo.png', await sharp({ create: { width: 20, height: 10, channels: 3, background: '#336699' } }).png().toBuffer());
});
afterAll(() => t.stop());

const item = async () => ((await t.admin('GET', '/api/media')).body as MediaItem[]).find((m) => m._id === 'photo')!;

describe('nom et dossiers des médias', () => {
  it('renomme sans casser l’ancienne adresse ni changer l’extension', async () => {
    const res = await t.admin('PUT', '/api/media/photo', { name: '../Été au lac.exe' });
    expect(res.status).toBe(200);
    expect(res.body.filename).toMatch(/^-Été au lac-exe\.png$/);
    expect((await t.admin('PUT', '/api/media/photo', { name: 'Lac.PNG' })).body.filename).toBe('Lac.png');
    expect((await t.admin('GET', '/media/photo/photo.png')).status).toBe(200);
    expect((await t.admin('PUT', '/api/media/absent', { name: 'x' })).status).toBe(404);
    expect((await t.anon('PUT', '/api/media/photo', { name: 'x' })).status).toBe(401);
  });

  it('classe dans un dossier, puis le supprime sans supprimer les fichiers', async () => {
    const folder = (await t.admin('POST', '/api/media-folders', { name: 'Événements' })).body;
    expect((await t.admin('POST', '/api/media-folders', { name: 'événements' })).status).toBe(409);
    expect((await t.admin('PUT', '/api/media/photo', { folder: 'absent' })).status).toBe(404);
    expect((await t.admin('PUT', '/api/media/photo', { folder: folder._id })).body).toMatchObject({ folder: folder._id, filename: 'Lac.png' });
    expect((await t.admin('PUT', `/api/media-folders/${folder._id}`, { name: 'Fêtes' })).status).toBe(200);
    expect((await t.admin('GET', '/api/media-folders')).body).toEqual([{ _id: folder._id, name: 'Fêtes' }]);

    const exported = (await t.admin('GET', '/api/export?scope=site&media=1')).body;
    expect(exported.data.media[0].folder).toBe('Fêtes');

    expect((await t.admin('DELETE', `/api/media-folders/${folder._id}`)).status).toBe(200);
    expect((await item()).folder).toBeUndefined();
    expect((await item()).filename).toBe('Lac.png');
  });
});
