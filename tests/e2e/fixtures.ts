import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import { test as base, expect, type Page } from '@playwright/test';
import { tempStorage } from '../storage';

export const PASSWORD = 'motdepasse-test';
interface Site { url: string; token: string }

/** Chaque processus de test a son serveur compilé et sa base temporaire. */
export const test = base.extend<{ admin: Page; problems: string[] }, { isolate: string; serverEnv: Record<string, string>; site: Site; ready: Site }>({
  // `test.use({ isolate: 'nom' })` donne à un fichier son propre serveur : site non installé, limites de connexion vierges.
  isolate: ['', { option: true, scope: 'worker' }],
  /** Variables propres au serveur d'un fichier isolé. */
  serverEnv: [{}, { option: true, scope: 'worker' }],
  site: [
    async ({ isolate, serverEnv }, use) => {
      void isolate;
      // E2E_STORE=files fait tourner les mêmes tests avec l'enregistrement en fichiers.
      const storage = await tempStorage(process.env.E2E_STORE ?? 'mongo');
      const server = spawn('node', [resolve('apps/server/dist/server.e2e.js')], { env: { ...process.env, MONGODB_URI: '', SQLITE_PATH: '', ...storage.env, PORT: '0', HOST: '127.0.0.1', API_ALLOW_PRIVATE_HOSTS: '127.0.0.1', TELEMETRY: 'false', GEOCODING: 'false', ...serverEnv } });
      const site = await new Promise<Site>((ok, fail) => {
        let out = '';
        const read = (d: Buffer) => {
          out += d;
          const token = /Jeton d'installation : (\w+)/.exec(out)?.[1];
          const url = /prêt : (\S+)/.exec(out)?.[1];
          if (token && url) ok({ url, token });
        };
        server.stdout.on('data', read);
        server.stderr.on('data', (d: Buffer) => { process.stderr.write(d); read(d); });
        server.on('exit', () => fail(new Error(out)));
      });
      await use(site);
      server.removeAllListeners('exit');
      server.kill();
      await storage.remove();
    },
    { scope: 'worker' },
  ],
  ready: [
    async ({ site }, use) => {
      if (!((await (await fetch(`${site.url}/api/setup`)).json()) as { needed: boolean }).needed) return use(site);
      const res = await fetch(`${site.url}/api/setup`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token: site.token, siteName: 'Atelier Nord', name: 'Ada', email: 'admin@test.ca', password: PASSWORD }) });
      if (!res.ok) throw new Error(await res.text());
      await use(site);
    },
    { scope: 'worker' },
  ],
  problems: async ({ page }, use) => {
    const list: string[] = [];
    page.on('pageerror', (e) => list.push(e.message));
    page.on('console', (m) => m.type() === 'error' && list.push(m.text()));
    await use(list);
  },
  admin: async ({ page, ready, problems }, use) => {
    void problems;
    const res = await page.request.post(`${ready.url}/api/auth/login`, { data: { email: 'admin@test.ca', password: PASSWORD } });
    expect(res.ok(), await res.text()).toBe(true);
    // Les parcours trouvent tous les liens du menu; le repli des catégories a son propre test (menu-admin).
    await page.addInitScript(() => localStorage.getItem('ol-admin-nav') ?? localStorage.setItem('ol-admin-nav', JSON.stringify({ '/themes': true, '/collections': true, '/verification': true })));
    await page.addInitScript(() => localStorage.getItem('ol-admin-nav-advanced') ?? localStorage.setItem('ol-admin-nav-advanced', '1'));
    await page.addInitScript(() => localStorage.getItem('ol-editor-advanced') ?? localStorage.setItem('ol-editor-advanced', '1'));
    await page.goto(`${ready.url}/admin/`);
    await use(page);
  },
});
export { expect };
