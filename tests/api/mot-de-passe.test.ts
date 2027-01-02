import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Mail } from '../../apps/server/src/mail';
import { PASSWORD, startApp, type TestApp } from './helpers';

let t: TestApp;
const sent: Mail[] = [];
beforeAll(async () => {
  t = await startApp({ PUBLIC_URL: 'https://exemple.test' }, true, undefined, async (mail) => void sent.push(mail));
});
afterAll(() => t.stop());

const tokenFrom = (mail: Mail) => /reinitialiser#([\w-]+)/.exec(mail.text)![1]!;

describe('mot de passe oublié de l’administration', () => {
  it('ne révèle pas les adresses inconnues', async () => {
    expect((await t.anon('GET', '/api/auth/forgot')).body).toEqual({ available: true });
    expect((await t.anon('POST', '/api/auth/forgot', { email: 'inconnu@test.ca' })).status).toBe(200);
    await new Promise((r) => setTimeout(r, 100));
    expect(sent).toHaveLength(0);
  });

  it('change le mot de passe une seule fois et ferme les sessions', async () => {
    expect((await t.anon('POST', '/api/auth/forgot', { email: 'Admin@test.ca' })).status).toBe(200);
    await expect.poll(() => sent.length).toBe(1);
    const token = tokenFrom(sent[0]!);
    expect((await t.anon('POST', '/api/auth/reset', { token, password: 'court' })).status).toBe(400);
    expect((await t.anon('POST', '/api/auth/reset', { token, password: 'nouveau-mot-de-passe' })).status).toBe(200);
    expect((await t.admin('GET', '/api/users')).status).toBe(401);
    await expect(t.login('admin@test.ca', PASSWORD)).rejects.toThrow();
    await t.login('admin@test.ca', 'nouveau-mot-de-passe');
    expect((await t.anon('POST', '/api/auth/reset', { token, password: 'encore-un-autre' })).status).toBe(410);
  });
});

describe('sans envoi de courriels', () => {
  it('reste fermé', async () => {
    const bare = await startApp();
    expect((await bare.anon('GET', '/api/auth/forgot')).body).toEqual({ available: false });
    expect((await bare.anon('POST', '/api/auth/forgot', { email: 'admin@test.ca' })).status).toBe(409);
    await bare.stop();
  });
});
