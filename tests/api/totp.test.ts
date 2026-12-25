import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { resetPassword } from '../../apps/server/src/auth/reset';
import { base32Decode, currentStep, hotp } from '../../apps/server/src/auth/totp';
import { PASSWORD, startApp, type TestApp } from './helpers';

let t: TestApp;
let secret = '';
let recovery: string[] = [];
const email = 'ecriture@test.ca';
beforeAll(async () => {
  t = await startApp();
});
afterAll(() => t.stop());

const codeAt = (offset: number) => hotp(base32Decode(secret), currentStep() + offset);
const attempt = (code?: string, password = PASSWORD) => t.anon('POST', '/api/auth/login', { email, password, code });

describe('double authentification', () => {
  it('ne s’active qu’avec le mot de passe et un premier code juste', async () => {
    const user = await t.addUser('ecriture');
    expect((await user('POST', '/api/auth/totp/setup', { password: 'faux' })).status).toBe(400);
    const setup = await user('POST', '/api/auth/totp/setup', { password: PASSWORD });
    secret = setup.body.secret;
    expect(setup.body.uri).toContain(`secret=${secret}`);
    expect((await user('POST', '/api/auth/totp/enable', { password: PASSWORD, secret, code: '000' })).status).toBe(400);
    const enabled = await user('POST', '/api/auth/totp/enable', { password: PASSWORD, secret, code: codeAt(-1) });
    expect(enabled.status).toBe(200);
    recovery = enabled.body.recoveryCodes;
    expect(recovery).toHaveLength(8);
    expect((await user('GET', '/api/auth/me')).body.user.totp).toBe(true);
  });

  it('demande le code après un mot de passe juste seulement', async () => {
    expect((await attempt(undefined, 'faux-mot-de-passe')).body.details).toBeUndefined();
    const missing = await attempt();
    expect(missing.status).toBe(401);
    expect(missing.body.details).toEqual({ totp: true });
  });

  it('n’accepte chaque code qu’une fois', async () => {
    const code = codeAt(0);
    expect((await attempt(code)).status).toBe(200);
    expect((await attempt(code)).status).toBe(401);
    expect((await attempt(recovery[0].toLowerCase())).status).toBe(200);
    expect((await attempt(recovery[0])).status).toBe(401);
  });

  it('ne laisse jamais sortir le secret', async () => {
    const users = await t.admin('GET', '/api/users');
    const browser = await t.admin('GET', '/api/db/users');
    for (const body of [users.body, browser.body]) expect(JSON.stringify(body)).not.toContain(secret);
    expect((await t.admin('GET', `/api/db/users?filter=${encodeURIComponent('{"totp.secret":{"$gt":"A"}}')}`)).status).toBe(400);
  });

  it('redonne accès par la commande de réinitialisation', async () => {
    const kept = await resetPassword(t.store, ' ECRITURE@test.ca ');
    expect(kept.twoFactor).toBe(true);
    expect((await attempt(undefined, kept.password)).body.details).toEqual({ totp: true });
    const cleared = await resetPassword(t.store, email, { disable2fa: true });
    expect((await attempt(undefined, cleared.password)).status).toBe(200);
    await expect(resetPassword(t.store, 'inconnu@test.ca')).rejects.toThrow('Aucun compte');
  });

  it('peut être retirée par un administrateur', async () => {
    const id = (await t.store.users.findOne({ email }))!._id;
    await t.store.users.updateOne({ _id: id }, { $set: { totp: { secret, lastStep: 0, recovery: [] } } });
    expect((await t.admin('DELETE', `/api/users/${id}/totp`)).status).toBe(200);
    expect((await t.store.users.findOne({ _id: id }))!.totp).toBeNull();
  });
});
