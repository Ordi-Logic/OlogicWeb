import type { FastifyBaseLogger } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Mail, Mailer } from '../../apps/server/src/mail';
import { createMailings } from '../../apps/server/src/mailings';
import { startApp, type TestApp } from './helpers';

let t: TestApp;
let member: Awaited<ReturnType<TestApp['addUser']>>;
const sent: Mail[] = [];
let down = false;
const send = async (mail: Mail) => {
  if (down) throw new Error('serveur SMTP en panne');
  sent.push(mail);
};
beforeAll(async () => {
  t = await startApp({ PUBLIC_URL: 'https://exemple.test' }, true, undefined, send);
  member = await t.addUser('membre');
});
afterAll(() => t.stop());
beforeEach(() => {
  sent.length = 0;
  down = false;
});

/** La file d'un serveur qui vient de démarrer, avancée à la main. */
const queue = () => createMailings(t.store, { publicUrl: 'https://exemple.test' }, { send } as Mailer, { warn: () => undefined, error: () => undefined } as unknown as FastifyBaseLogger);
const addMember = (id: string, extra: object = {}) =>
  t.store.users.insertOne({ _id: id, name: id, email: `${id}@exemple.test`, role: 'membre', passwordHash: 'x', createdAt: '', lastLoginAt: null, ...extra });
const message = { subject: 'Réunion', text: 'Jeudi à 19 h.', audience: { type: 'members' } };
const create = async (values: object = {}) => {
  const r = await t.admin('POST', '/api/mailings', { ...message, ...values });
  expect(r.status).toBe(200);
  return r.body._id as string;
};
const state = async (id: string) => (await t.admin('GET', '/api/mailings')).body.find((m: { _id: string }) => m._id === id);
const drain = async (times = 6) => {
  for (let n = 0; n < times; n++) await queue().tick();
};

describe('envoi aux membres', () => {
  beforeAll(async () => {
    await addMember('ana');
    await addMember('bob');
    await addMember('attente', { status: 'pending' });
  });

  it('vise les membres actifs, un message par personne, même après un redémarrage', async () => {
    expect((await t.admin('POST', '/api/mailings/recipients', { type: 'members' })).body.count).toBe(3);
    const id = await create();
    await queue().tick();
    expect(await state(id)).toMatchObject({ total: 3, sent: 1, status: 'sending' });
    await drain();
    expect(sent.map((m) => m.to).sort()).toEqual(['ana@exemple.test', 'bob@exemple.test', 'membre@test.ca']);
    expect(await state(id)).toMatchObject({ sent: 3, failed: 0, status: 'done' });
    expect((await state(id)).recipients).toBeUndefined();
    expect(sent[0].subject).toBe('[Site test] Réunion');
    expect(sent[0].headers!['List-Unsubscribe']).toContain('https://exemple.test/courriels/desabonnement?adresse=');
  });

  it('ne fait pas partir deux fois le même message quand deux files se croisent', async () => {
    await create();
    for (let n = 0; n < 5; n++) await Promise.all([queue().tick(), queue().tick()]);
    expect(new Set(sent.map((m) => m.to)).size).toBe(sent.length);
    expect(sent).toHaveLength(3);
  });

  it('désabonne par le lien signé, après confirmation', async () => {
    await create();
    await drain();
    const mail = sent.find((m) => m.to === 'ana@exemple.test')!;
    const url = mail.headers!['List-Unsubscribe'].slice(1, -1).replace('https://exemple.test', '');
    expect((await t.anon('GET', url)).status).toBe(200);
    expect((await t.admin('POST', '/api/mailings/recipients', { type: 'members' })).body.count).toBe(3);
    expect((await t.anon('GET', url.replace('ana%40', 'bob%40'))).status).toBe(410);
    expect((await t.anon('POST', url)).status).toBe(200);
    expect((await t.admin('POST', '/api/mailings/recipients', { type: 'members' })).body.count).toBe(2);
  });

  it('laisse un membre choisir depuis son compte', async () => {
    const post = (recevoir: string) => member('POST', '/espace-membre/profil/courriels', recevoir ? { recevoir } : {});
    const count = async () => (await t.admin('POST', '/api/mailings/recipients', { type: 'members' })).body.count as number;
    const before = await count();
    expect((await post('')).status).toBe(200);
    expect(await count()).toBe(before - 1);
    await post('on');
    expect(await count()).toBe(before);
  });

  it('peut être arrêté, repris, puis supprimé', async () => {
    const id = await create();
    await queue().tick();
    expect((await t.admin('DELETE', `/api/mailings/${id}`)).status).toBe(409);
    expect((await t.admin('POST', `/api/mailings/${id}/stop`)).body.status).toBe('stopped');
    await drain();
    expect(sent).toHaveLength(1);
    expect((await t.admin('POST', `/api/mailings/${id}/resume`)).body.status).toBe('sending');
    await drain();
    expect(sent).toHaveLength(2);
    expect((await t.admin('DELETE', `/api/mailings/${id}`)).status).toBe(200);
  });

  it('s’arrête après des échecs répétés', async () => {
    for (const id of ['c1', 'c2', 'c3', 'c4', 'c5']) await addMember(id);
    const id = await create();
    down = true;
    const one = queue();
    for (let n = 0; n < 8; n++) await one.tick();
    expect(await state(id)).toMatchObject({ failed: 5, sent: 0, status: 'stopped' });
  });

  it('écrit aux inscrits d’une activité sans lien de désabonnement', async () => {
    const activity = (await t.admin('POST', '/api/activities', { title: 'Sortie', date: '2030-01-01' })).body;
    await t.store.registrations.insertOne({ _id: 'r1', activityId: activity._id, name: 'Ana', email: 'ana@exemple.test', status: 'confirmed', lang: 'fr', createdAt: '' });
    await create({ audience: { type: 'activity', activityId: activity._id } });
    // Les envois précédents passent d'abord.
    await drain(20);
    const mail = sent.filter((m) => m.text.includes('inscrit à « Sortie »'));
    // Le désabonnement des messages aux membres ne retient pas un avis d'activité.
    expect(mail.map((m) => m.to)).toEqual(['ana@exemple.test']);
    expect(mail[0].headers).toBeUndefined();
  });

  it('envoie un essai à son auteur et reprend un article', async () => {
    expect((await t.admin('POST', '/api/mailings/test', message)).body.to).toBe('admin@test.ca');
    expect(sent.map((m) => m.to)).toEqual(['admin@test.ca']);
    const post = (await t.admin('POST', '/api/posts', { title: 'Nouvelle', slug: 'nouvelle', excerpt: 'Résumé', status: 'published' })).body;
    expect((await t.admin('GET', `/api/mailings/article/${post._id}`)).body).toEqual({ subject: 'Nouvelle', text: 'Résumé\n\nhttps://exemple.test/articles/nouvelle' });
  });

  it('est réservé aux administrateurs', async () => {
    const editor = await t.addUser('ecriture');
    for (const who of [editor, member, t.anon]) expect([401, 403]).toContain((await who('POST', '/api/mailings', message)).status);
  });
});

it('refuse l’envoi sans PUBLIC_URL', async () => {
  const other = await startApp({}, true, undefined, send);
  expect((await other.admin('POST', '/api/mailings', message)).status).toBe(409);
  await other.stop();
});
