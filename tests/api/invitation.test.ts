import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Mail } from '../../apps/server/src/mail';
import { PASSWORD, startApp, type TestApp } from './helpers';

let t: TestApp;
const sent: Mail[] = [];
let broken = false;
beforeAll(async () => {
  t = await startApp({ PUBLIC_URL: 'https://exemple.test' }, true, undefined, async (mail) => {
    if (broken) throw new Error('SMTP en panne');
    sent.push(mail);
  });
});
afterAll(() => t.stop());

const last = () => sent[sent.length - 1]!.text;
const temporaryFrom = (text: string) => /Mot de passe temporaire : (\S+)/.exec(text)![1]!;
const create = async (email: string, roles: string[], mode: 'password' | 'link') => {
  const r = await t.admin('POST', '/api/users', { name: email, email, roles, invite: mode });
  expect(r.status).toBe(200);
  return r.body as { _id: string; invited?: boolean; emailSent: boolean; temporaryPassword?: string };
};
const signIn = (email: string, password: string) => t.anon('POST', '/api/auth/login', { email, password });
const siteSignIn = (email: string, password: string) => t.app.inject({ method: 'POST', url: '/espace-membre/connexion', headers: { 'content-type': 'application/x-www-form-urlencoded' }, payload: new URLSearchParams({ email, password }).toString() });
const confirm = (jeton: string, password: string) => t.app.inject({ method: 'POST', url: '/espace-membre/confirmer', headers: { 'content-type': 'application/x-www-form-urlencoded' }, payload: new URLSearchParams({ jeton, password, again: password }).toString() });

describe('invitation avec mot de passe temporaire', () => {
  it('n’ouvre aucune session avant qu’un autre mot de passe soit choisi (administration)', async () => {
    const user = await create('web@test.ca', ['web'], 'password');
    expect(user).toMatchObject({ invited: true, emailSent: true });
    expect(user.temporaryPassword).toBeUndefined();
    expect(last()).toContain('https://exemple.test/admin/');
    const temporary = temporaryFrom(last());

    const first = await signIn('web@test.ca', temporary);
    expect(first.status).toBe(200);
    expect(first.headers['set-cookie']).toBeUndefined();
    const token = /^\/admin\/reinitialiser#([\w-]+)$/.exec(first.body.choose)![1]!;

    expect((await t.anon('POST', '/api/auth/reset', { token, password: temporary })).status).toBe(400);
    expect((await t.anon('POST', '/api/auth/reset', { token, password: 'mon-mot-de-passe' })).status).toBe(200);
    expect((await signIn('web@test.ca', temporary)).status).toBe(401);
    const done = await signIn('web@test.ca', 'mon-mot-de-passe');
    expect(done.headers['set-cookie']).toBeDefined();
    expect(done.body.invited).toBeUndefined();
  });

  it('mène un membre au choix du mot de passe depuis le site', async () => {
    await create('membre@test.ca', ['membre'], 'password');
    expect(last()).toContain('https://exemple.test/espace-membre/connexion');
    const temporary = temporaryFrom(last());

    const first = await siteSignIn('membre@test.ca', temporary);
    expect(first.statusCode).toBe(303);
    expect(first.headers['set-cookie']).toBeUndefined();
    const jeton = /^\/espace-membre\/confirmer\?jeton=([\w-]+)$/.exec(String(first.headers.location))![1]!;

    expect((await confirm(jeton, temporary)).statusCode).toBe(400);
    expect((await confirm(jeton, 'mot-de-passe-choisi')).statusCode).toBe(200);
    expect((await siteSignIn('membre@test.ca', 'mot-de-passe-choisi')).headers['set-cookie']).toBeDefined();
  });

  it('expire, et le renvoi remplace l’ancien', async () => {
    const user = await create('lent@test.ca', ['web'], 'password');
    const old = temporaryFrom(last());
    await t.store.users.updateOne({ _id: user._id }, { $set: { invite: { expiresAt: '2000-01-01T00:00:00.000Z' } } });
    expect((await signIn('lent@test.ca', old)).status).toBe(403);

    expect((await t.admin('POST', `/api/users/${user._id}/invite`, { mode: 'password' })).status).toBe(200);
    expect((await signIn('lent@test.ca', old)).status).toBe(401);
    expect((await signIn('lent@test.ca', temporaryFrom(last()))).body.choose).toBeDefined();
  });

  it('rend le mot de passe à l’administrateur quand le courriel ne part pas', async () => {
    broken = true;
    const user = await create('panne@test.ca', ['web'], 'password');
    broken = false;
    expect(user.emailSent).toBe(false);
    expect((await signIn('panne@test.ca', user.temporaryPassword!)).body.choose).toBeDefined();
  });

  it('annule le mot de passe temporaire quand l’adresse est corrigée', async () => {
    const user = await create('faute@test.ca', ['web'], 'password');
    const temporary = temporaryFrom(last());
    const r = await t.admin('PUT', `/api/users/${user._id}`, { name: 'Faute', email: 'juste@test.ca', roles: ['web'] });
    expect(r.body.invited).toBe(true);
    expect((await signIn('juste@test.ca', temporary)).status).toBe(401);
  });
});

describe('invitation par lien d’activation', () => {
  it('laisse un administrateur invité choisir son mot de passe', async () => {
    await create('lien@test.ca', ['web'], 'link');
    expect(last()).not.toContain('Mot de passe temporaire');
    const token = /reinitialiser#([\w-]+)/.exec(last())![1]!;
    expect((await t.anon('POST', '/api/auth/reset', { token, password: 'mon-mot-de-passe' })).status).toBe(200);
    expect((await signIn('lien@test.ca', 'mon-mot-de-passe')).headers['set-cookie']).toBeDefined();
  });

  it('en fait autant pour un membre', async () => {
    await create('lienmembre@test.ca', ['membre'], 'link');
    const jeton = /confirmer\?jeton=([\w-]+)/.exec(last())![1]!;
    expect((await confirm(jeton, 'mot-de-passe-choisi')).statusCode).toBe(200);
    expect((await siteSignIn('lienmembre@test.ca', 'mot-de-passe-choisi')).headers['set-cookie']).toBeDefined();
  });
});

describe('mot de passe oublié depuis le site', () => {
  it('envoie à un administrateur le lien de l’administration', async () => {
    const before = sent.length;
    const r = await t.app.inject({ method: 'POST', url: '/espace-membre/mot-de-passe', headers: { 'content-type': 'application/x-www-form-urlencoded' }, payload: 'email=admin%40test.ca' });
    expect(r.statusCode).toBe(200);
    await expect.poll(() => sent.length).toBe(before + 1);
    expect(last()).toContain('/admin/reinitialiser#');
    await t.login('admin@test.ca', PASSWORD);
  });
});

describe('sans envoi de courriels', () => {
  it('affiche le mot de passe temporaire et refuse le lien', async () => {
    const bare = await startApp();
    const body = { name: 'Sans', email: 'sans@test.ca', roles: ['web'] };
    expect((await bare.admin('POST', '/api/users', { ...body, invite: 'link' })).status).toBe(409);
    const r = await bare.admin('POST', '/api/users', { ...body, invite: 'password' });
    expect(r.body).toMatchObject({ emailSent: false, temporaryPassword: expect.any(String) });
    await bare.stop();
  });
});
