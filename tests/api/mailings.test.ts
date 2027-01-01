import type { FastifyBaseLogger } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Mail, Mailer } from '../../apps/server/src/mail';
import { solves } from '../../apps/server/src/captcha';
import { createMailings } from '../../apps/server/src/mailings';
import { testKeys } from '../license';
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
  t.store.users.insertOne({ _id: id, name: id, email: `${id}@exemple.test`, roles: ['membre'], passwordHash: 'x', createdAt: '', lastLoginAt: null, ...extra });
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
    const editor = await t.addUser('web');
    for (const who of [editor, member, t.anon]) expect([401, 403]).toContain((await who('POST', '/api/mailings', message)).status);
  });
});

it('refuse l’envoi sans PUBLIC_URL', async () => {
  const other = await startApp({}, true, undefined, send);
  expect((await other.admin('POST', '/api/mailings', message)).status).toBe(409);
  await other.stop();
});

describe('infolettre', () => {
  let address = 0;
  const ip = () => `10.4.0.${++address}`;
  const post = async (url: string, values: Record<string, string> = {}, app = t) => {
    const res = await app.app.inject({ method: 'POST', url, payload: new URLSearchParams(values).toString(), remoteAddress: ip(), headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' } });
    return { status: res.statusCode, body: res.body };
  };
  const subscribe = async (email: string, extra: Record<string, string> = {}) => {
    const task = (await t.app.inject({ url: '/courriels/abonnement/captcha', remoteAddress: ip() })).json() as { id: string };
    let n = 0;
    while (!solves(task.id, String(n))) n++;
    return post('/courriels/abonnement', { email, _captcha: `${task.id}:${n}`, ...extra });
  };
  const linkIn = (mail: Mail) => /https:\/\/exemple\.test(\/courriels\/\S+)/.exec(mail.text!)![1]!;
  const list = async () => (await t.admin('GET', '/api/subscribers')).body.map((s: { email: string }) => s.email);
  const later = (email: string, hours: number) => t.store.subscribers.updateOne({ _id: email }, { $set: { sentAt: new Date(Date.now() - hours * 3600_000).toISOString() } });

  it('demande le captcha et ignore le champ piège', async () => {
    expect((await post('/courriels/abonnement', { email: 'zoe@exemple.test' })).status).toBe(400);
    expect((await subscribe('pas-une-adresse')).status).toBe(400);
    expect((await post('/courriels/abonnement', { email: 'zoe@exemple.test', _site_web: 'x' })).status).toBe(200);
    expect(sent).toEqual([]);
    expect(await t.store.subscribers.countDocuments()).toBe(0);
  });

  it('n’abonne qu’après un clic sur la page de confirmation', async () => {
    const first = await subscribe('Lea@Exemple.test');
    expect(first.status).toBe(200);
    expect(sent.map((m) => m.to)).toEqual(['lea@exemple.test']);
    const link = linkIn(sent[0]!);
    // Deux demandes rapprochées ne font qu'un courriel, avec la même réponse.
    expect((await subscribe('lea@exemple.test')).body).toBe(first.body);
    expect(sent).toHaveLength(1);
    // La visite du lien, comme en font les logiciels de courriel, ne confirme rien.
    expect((await t.app.inject({ url: link })).statusCode).toBe(200);
    expect(await list()).toEqual([]);
    expect((await post(link)).status).toBe(200);
    expect(await list()).toEqual(['lea@exemple.test']);
    // Le lien ne sert qu'une fois, et un abonné ne reçoit pas de nouveau courriel.
    expect((await post(link)).status).toBe(410);
    sent.length = 0;
    expect((await subscribe('lea@exemple.test')).body).toBe(first.body);
    expect(sent).toEqual([]);
    expect((await t.admin('GET', '/api/subscribers.csv')).body).toContain('lea@exemple.test');
  });

  it('refuse un lien de plus de 48 heures', async () => {
    await subscribe('tard@exemple.test');
    await later('tard@exemple.test', 49);
    expect((await post(linkIn(sent[0]!))).status).toBe(410);
    expect(await list()).not.toContain('tard@exemple.test');
  });

  it('envoie aux abonnés confirmés, puis respecte le désabonnement et le réabonnement', async () => {
    await subscribe('max@exemple.test');
    await post(linkIn(sent[0]!));
    await subscribe('jamais@exemple.test');
    sent.length = 0;
    await create({ audience: { type: 'subscribers' } });
    await drain();
    expect(sent.map((m) => m.to).sort()).toEqual(['lea@exemple.test', 'max@exemple.test']);
    expect(sent[0]!.text).toContain('abonné à l’infolettre');

    const leave = linkIn(sent.find((m) => m.to === 'max@exemple.test')!);
    // Désabonnement pendant un envoi : le message restant ne part pas.
    sent.length = 0;
    await create({ audience: { type: 'subscribers' } });
    expect((await post(leave)).status).toBe(200);
    await drain();
    expect(sent.map((m) => m.to)).toEqual(['lea@exemple.test']);
    expect(await list()).toEqual(['lea@exemple.test']);

    sent.length = 0;
    await subscribe('max@exemple.test');
    await post(linkIn(sent[0]!));
    expect((await list()).sort()).toEqual(['lea@exemple.test', 'max@exemple.test']);
  });

  it('laisse l’administrateur retirer une adresse', async () => {
    expect((await member('GET', '/api/subscribers')).status).toBe(403);
    expect((await t.admin('DELETE', `/api/subscribers/${encodeURIComponent('max@exemple.test')}`)).status).toBe(200);
    expect(await list()).toEqual(['lea@exemple.test']);
  });

  it('est fermée sans le Pro', async () => {
    const free = await startApp({ PUBLIC_URL: 'https://exemple.test' }, true, undefined, send, testKeys);
    try {
      expect((await free.app.inject({ url: '/courriels/abonnement/captcha' })).statusCode).toBe(404);
      expect((await post('/courriels/abonnement', { email: 'a@exemple.test' }, free)).status).toBe(404);
    } finally {
      await free.stop();
    }
  });
});
