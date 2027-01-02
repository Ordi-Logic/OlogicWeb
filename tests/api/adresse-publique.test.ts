import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApp, type TestApp } from './helpers';

let t: TestApp;
beforeAll(async () => {
  t = await startApp({ PUBLIC_URL: 'https://fichier.test' });
});
afterAll(() => t.stop());

describe('adresse publique du site', () => {
  it('celle de l’administration remplace PUBLIC_URL sans redémarrage, et son retrait la rend', async () => {
    expect((await t.admin('GET', '/api/mail/public-url')).body).toEqual({ url: '', fallback: 'https://fichier.test' });
    const saved = await t.admin('PUT', '/api/mail/public-url', { url: 'https://Site.test/' });
    expect(saved.body.url).toBe('https://site.test');
    expect((await t.app.inject('/sitemap.xml')).body).toContain('https://site.test/');
    await t.admin('PUT', '/api/mail/public-url', { url: '' });
    expect((await t.app.inject('/sitemap.xml')).body).toContain('https://fichier.test/');
  });

  it('refuse une adresse avec un chemin ou sans http', async () => {
    for (const url of ['exemple.com', 'ftp://exemple.com', 'https://exemple.com/site', 'https://a@exemple.com'])
      expect((await t.admin('PUT', '/api/mail/public-url', { url })).status, url).toBe(400);
  });
});
