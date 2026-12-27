import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApp, type TestApp } from './helpers';

let t: TestApp;
beforeAll(async () => { t = await startApp(); });
afterAll(async () => { await t.stop(); });

const photo = () => sharp({ create: { width: 4, height: 2, channels: 3, background: '#c33' } }).withExif({ IFD0: { Copyright: 'SECRET-AUTEUR' } }).jpeg().toBuffer();
const upload = async () => {
  const boundary = 'limite';
  const payload = Buffer.concat([Buffer.from(`--${boundary}\r\ncontent-disposition: form-data; name="file"; filename="a.jpg"\r\ncontent-type: image/jpeg\r\n\r\n`), await photo(), Buffer.from(`\r\n--${boundary}--\r\n`)]);
  const login = await t.app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: 'admin@test.ca', password: 'motdepasse-test' } });
  const res = await t.app.inject({ method: 'POST', url: '/api/media', payload, headers: { cookie: String([login.headers['set-cookie']].flat()[0]).split(';')[0], 'content-type': `multipart/form-data; boundary=${boundary}` } });
  expect(res.statusCode, res.body).toBe(200);
  return (JSON.parse(res.body) as { url: string; size: number }[])[0];
};
const served = async (url: string) => (await t.app.inject({ method: 'GET', url })).rawPayload;

describe('métadonnées des photos', () => {
  it('sont retirées au téléversement, ou plus tard à la demande', async () => {
    expect((await served((await upload()).url)).includes('SECRET-AUTEUR')).toBe(false);

    const settings = (await t.admin('GET', '/api/settings')).body;
    expect((await t.admin('PUT', '/api/settings', { ...settings, keepPhotoMetadata: true })).status).toBe(200);
    const kept = await upload();
    expect((await served(kept.url)).includes('SECRET-AUTEUR')).toBe(true);

    expect((await t.anon('POST', '/api/media/clean', {})).status).toBe(401);
    expect((await t.admin('POST', '/api/media/clean', {})).body).toEqual({ cleaned: 1, failed: 0 });
    const clean = await served(kept.url);
    expect(clean.includes('SECRET-AUTEUR')).toBe(false);
    const list = (await t.admin('GET', '/api/media')).body as { url: string; size: number }[];
    expect(list).toHaveLength(2);
    expect(list.find((m) => m.url === kept.url)!.size).toBe(clean.length);
    expect((await t.admin('POST', '/api/media/clean', {})).body).toEqual({ cleaned: 0, failed: 0 });
  });
});
