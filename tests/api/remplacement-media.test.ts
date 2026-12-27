import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { saveMedia } from '../../apps/server/src/routes/media';
import { startApp, PASSWORD, type TestApp } from './helpers';

let t: TestApp;
let cookie: string;
const png = (width: number, height: number, background = '#336699') => sharp({ create: { width, height, channels: 3, background } }).png().toBuffer();
const pdf = (text: string) => Buffer.from(`%PDF-1.4\n${text}`);

beforeAll(async () => {
  t = await startApp();
  await saveMedia(t.store, 'photo', 'photo.png', await png(2000, 1000));
  await saveMedia(t.store, 'horaire', 'horaire.pdf', pdf('ancien'));
  const res = await t.app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: 'admin@test.ca', password: PASSWORD } });
  cookie = String([res.headers['set-cookie']].flat()[0]).split(';')[0];
});
afterAll(() => t.stop());

const get = (url: string, headers: Record<string, string> = {}) => t.app.inject({ method: 'GET', url, headers });
const replace = (id: string, filename: string, content: Buffer, as = cookie) => {
  const boundary = 'limite-de-test';
  const payload = Buffer.concat([
    Buffer.from(`--${boundary}\r\ncontent-disposition: form-data; name="file"; filename="${filename}"\r\ncontent-type: application/octet-stream\r\n\r\n`),
    content,
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);
  return t.app.inject({ method: 'PUT', url: `/api/media/${id}/content`, payload, headers: { cookie: as, 'content-type': `multipart/form-data; boundary=${boundary}` } });
};

describe('remplacement d’un fichier', () => {
  it('garde l’adresse et le nom, et refait dimensions, variantes et cache', async () => {
    const block = { id: 'img', type: 'image', props: { images: [{ src: '/media/photo/photo.png' }] }, layout: { desktop: { col: 1, span: 12, row: 1, rowSpan: 4 } } };
    const page = (await t.admin('POST', '/api/pages', { title: 'Photos' })).body;
    const saved = await t.admin('PUT', `/api/pages/${page._id}`, { version: page.version, slug: 'photos', draft: { ...page.draft, layout: { sections: [{ id: 's', blocks: [block] }] } } });
    await t.admin('POST', `/api/pages/${page._id}/publish`, { version: saved.body.version });

    const before = await get('/media/photo/photo.png?w=480');
    expect(before.headers['cache-control']).toBe('public, max-age=3600');
    expect((await get('/photos')).body).not.toContain('v=1');

    const res = await replace('photo', 'autre-nom.png', await png(1000, 1000, '#aa0000'));
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toMatchObject({ filename: 'photo.png', url: '/media/photo/photo.png', version: 1 });

    const after = await get('/media/photo/photo.png?w=480', { 'if-none-match': String(before.headers.etag) });
    expect(after.statusCode).toBe(200);
    expect(await sharp(after.rawPayload).metadata()).toMatchObject({ width: 480, height: 480 });
    expect((await t.store.variants.find().toArray()).map((f) => String(f._id))).toEqual(['photo-480-v1']);

    const html = (await get('/photos')).body;
    expect(html).toContain('src="/media/photo/photo.png?v=1"');
    expect(html).toContain('/media/photo/photo.png?w=480&v=1 480w');
    expect(html).toContain('width="1000" height="1000"');
  });

  it('remplace un document', async () => {
    expect((await replace('horaire', 'nouveau.pdf', pdf('nouveau'))).statusCode).toBe(200);
    const res = await get('/media/horaire/horaire.pdf');
    expect(res.body).toContain('nouveau');
    expect(res.headers['content-disposition']).toContain('horaire.pdf');
  });

  it('refuse un autre type, un fichier inconnu et le niveau lecture', async () => {
    const wrong = await replace('horaire', 'image.png', await png(10, 10));
    expect(wrong.statusCode).toBe(400);
    expect(wrong.json().error).toContain('même type');
    expect((await replace('absent', 'a.pdf', pdf('x'))).statusCode).toBe(404);
    await t.addUser('lecture');
    const res = await t.app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: 'lecture@test.ca', password: PASSWORD } });
    expect((await replace('horaire', 'a.pdf', pdf('x'), String([res.headers['set-cookie']].flat()[0]).split(';')[0])).statusCode).toBe(403);
    expect((await get('/media/horaire/horaire.pdf')).body).toContain('nouveau');
  });
});
