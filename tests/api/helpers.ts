import type { Role } from '../../packages/shared/src';
import { resolve } from 'node:path';
import type { InjectOptions } from 'fastify';
import { buildApp, type AppOptions } from '../../apps/server/src/app';
import type { SendMail } from '../../apps/server/src/mail';
import type { LicenseOptions } from '../../apps/server/src/license';
import type { FetchRelease } from '../../apps/server/src/update';
import { openStore } from '../../apps/server/src/store';
import { readEnv } from '../../apps/server/src/env';
import { tempStorage } from '../storage';

const root = resolve(import.meta.dirname, '../..');
export const PASSWORD = 'motdepasse-test';

export async function startApp(extraEnv: Record<string, string> = {}, setup = true, fetchRelease?: FetchRelease, sendMail?: SendMail, license: LicenseOptions = { publicKey: '' }, shopFetch?: typeof fetch, aiFetch?: typeof fetch, logger?: AppOptions['logger'], geoFetch: typeof fetch = async () => Response.json([])) {
  const storage = await tempStorage();
  const env = readEnv({ ...storage.env, ...extraEnv });
  const store = await openStore(env);
  let token = '';
  const app = await buildApp(store, { env, logger, fetchRelease, sendMail, mailInterval: 0, license, shopFetch, aiFetch, geoFetch, publicDir: resolve(root, 'apps/server/public'), adminDir: resolve(root, 'inexistant'), announceSetup: (t) => (token = t) });

  const as = (cookie: string) => async (method: InjectOptions['method'], url: string, payload?: unknown) => {
    const res = await app.inject({ method, url, payload: payload as InjectOptions['payload'], headers: cookie ? { cookie } : {} });
    const json = () => JSON.parse(res.body);
    return { status: res.statusCode, body: res.headers['content-type']?.toString().includes('json') ? json() : res.body, headers: res.headers };
  };
  const cookieOf = (h: Record<string, unknown>) => String([h['set-cookie']].flat()[0]).split(';')[0];
  const login = async (email: string, password = PASSWORD) => {
    const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password } });
    if (res.statusCode !== 200) throw new Error(res.body);
    return as(cookieOf(res.headers));
  };
  const anon = as('');
  let admin = anon;
  if (setup) {
    const res = await anon('POST', '/api/setup', { token, siteName: 'Site test', name: 'Ada', email: 'admin@test.ca', password: PASSWORD });
    if (res.status !== 200) throw new Error(JSON.stringify(res.body));
    admin = as(cookieOf(res.headers));
  }
  return {
    app, store, anon, admin, login, token: () => token,
    addUser: async (...roles: Role[]) => {
      const name = roles.join('-');
      const r = await admin('POST', '/api/users', { name, email: `${name}@test.ca`, password: PASSWORD, roles });
      if (r.status !== 200) throw new Error(JSON.stringify(r.body));
      return login(`${name}@test.ca`);
    },
    stop: async () => {
      await app.close();
      await store.close();
      await storage.remove();
    },
  };
}
export type TestApp = Awaited<ReturnType<typeof startApp>>;
