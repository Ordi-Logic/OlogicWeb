import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { StatsReport } from '@ologic/shared';
import { startApp, type TestApp } from './helpers';

let t: TestApp;
beforeAll(async () => { t = await startApp(); });
afterAll(async () => { await t.stop(); });

const visit = (url: string, headers: Record<string, string> = {}, method: 'GET' | 'HEAD' = 'GET') => t.app.inject({ method, url, headers: { 'user-agent': 'Mozilla/5.0 Firefox', host: 'site.test', ...headers } });
const report = async (days = 7) => (await t.admin('GET', `/api/stats?days=${days}`)).body as StatsReport;
const total = (r: StatsReport) => r.days.reduce((n, d) => [n[0] + d.views, n[1] + d.visits], [0, 0]);

describe('statistiques', () => {
  it('compte les pages vues, les visites et les provenances', async () => {
    const page = (await t.admin('POST', '/api/pages', { title: 'Contact' })).body;
    await t.admin('POST', `/api/pages/${page._id}/publish`, { version: page.version });
    await t.admin('POST', '/api/posts', { title: 'Billet', slug: 'billet', status: 'published' });

    await visit('/');
    await visit('/contact', { referer: 'https://exemple.com/liste?q=secret' });
    await visit('/contact', { referer: 'http://site.test/' });
    await visit('/articles/billet', { referer: 'http://site.test/contact' });

    const r = await report();
    expect(r.days).toHaveLength(7);
    expect(total(r)).toEqual([4, 2]);
    expect(r.pages).toEqual([{ key: '/contact', views: 2 }, { key: '/', views: 1 }, { key: '/articles/billet', views: 1 }]);
    expect(r.sources).toEqual([{ key: 'exemple.com', views: 1 }]);
    expect((await report(365)).days).toHaveLength(365);
  });

  it('ignore robots, préchargements, HEAD, introuvables, aperçus et personnes connectées', async () => {
    const before = total(await report());
    await visit('/', { 'user-agent': 'Googlebot/2.1' });
    await visit('/', { 'user-agent': '' });
    await visit('/', { 'sec-purpose': 'prefetch' });
    await visit('/', {}, 'HEAD');
    await visit('/nulle-part');
    await t.admin('GET', '/contact');
    const page = (await t.admin('GET', '/api/pages')).body.find((p: { slug: string }) => p.slug === 'contact');
    await t.admin('GET', `/api/pages/${page._id}/preview`);
    expect(total(await report())).toEqual(before);
  });

  it('ne compte rien quand la mesure est désactivée', async () => {
    const before = total(await report());
    await t.admin('PUT', '/api/settings', { statistics: false });
    await visit('/');
    const r = await report();
    expect([r.enabled, total(r)]).toEqual([false, before]);
    await t.admin('PUT', '/api/settings', { statistics: true });
  });

  it('demande une connexion', async () => {
    expect((await t.anon('GET', '/api/stats')).status).toBe(401);
  });

  it('écrit les compteurs en attente à l’arrêt', async () => {
    const other = await startApp();
    await other.app.inject({ method: 'GET', url: '/', headers: { 'user-agent': 'Mozilla/5.0' } });
    expect(await other.store.stats.countDocuments()).toBe(0);
    await other.app.close();
    expect(await other.store.stats.countDocuments()).toBe(2);
    await other.stop();
  });
});
