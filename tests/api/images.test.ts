import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { saveMedia } from '../../apps/server/src/routes/media';
import { startApp, type TestApp } from './helpers';

let t: TestApp;
beforeAll(async () => {
  t = await startApp();
  const png = (width: number, height: number) => sharp({ create: { width, height, channels: 3, background: '#336699' } }).png().toBuffer();
  await saveMedia(t.store, 'grande', 'grande.png', await png(2000, 1000));
  await saveMedia(t.store, 'petite', 'petite.png', await png(300, 200));
});
afterAll(() => t.stop());

const get = (url: string) => t.app.inject({ method: 'GET', url });
const variants = async () => (await t.store.variants.find().toArray()).map((f) => String(f._id)).sort();

describe('variantes d’images', () => {
  it('réduit à la largeur demandée, une seule fois', async () => {
    const [a, b] = await Promise.all([get('/media/grande/grande.png?w=480'), get('/media/grande/grande.png?w=480')]);
    for (const res of [a, b]) {
      expect(res.statusCode).toBe(200);
      expect(res.headers['content-type']).toBe('image/webp');
      expect(await sharp(res.rawPayload).metadata()).toMatchObject({ width: 480, height: 240 });
    }
    expect(await variants()).toEqual(['grande-480']);
  });

  it('refuse les autres largeurs et n’agrandit pas', async () => {
    expect((await get('/media/grande/grande.png?w=481')).statusCode).toBe(400);
    const small = await get('/media/petite/petite.png?w=960');
    expect(small.headers['content-type']).toBe('image/png');
    expect(await variants()).toEqual(['grande-480']);
  });

  it('propose les variantes dans le site public', async () => {
    const block = { id: 'img', type: 'image', props: { images: [{ src: '/media/grande/grande.png' }] }, layout: { desktop: { col: 1, span: 12, row: 1, rowSpan: 4 } } };
    const page = (await t.admin('POST', '/api/pages', { title: 'Photos' })).body;
    const draft = { ...page.draft, layout: { sections: [{ id: 's', blocks: [block] }] } };
    const saved = await t.admin('PUT', `/api/pages/${page._id}`, { version: page.version, slug: 'photos', draft });
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    await t.admin('POST', `/api/pages/${page._id}/publish`, { version: saved.body.version });
    const html = (await get('/photos')).body;
    expect(html).toContain('/media/grande/grande.png?w=1600 1600w');
    expect(html).toContain('width="2000" height="1000"');
    // Au-delà de 1600 px, l'original n'est pas proposé à l'écran.
    expect(html).not.toContain('2000w');
  });

  it('supprime les variantes avec l’image', async () => {
    expect((await t.admin('DELETE', '/api/media/grande')).status).toBe(200);
    expect(await variants()).toEqual([]);
  });
});
