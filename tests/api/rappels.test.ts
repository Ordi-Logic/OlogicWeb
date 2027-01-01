import { createHash } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createActivities } from '../../apps/server/src/activities';
import { readEnv } from '../../apps/server/src/env';
import type { Mail, Mailer } from '../../apps/server/src/mail';
import { startApp, type TestApp } from './helpers';

let t: TestApp;
const sent: Mail[] = [];
let down = false;
const send = async (mail: Mail) => {
  if (down) throw new Error('SMTP en panne');
  sent.push(mail);
};
beforeAll(async () => {
  t = await startApp();
  await t.store.settings.updateOne({ _id: 'site' }, { $set: { timeZone: 'UTC' } });
});
afterAll(() => t.stop());
beforeEach(async () => {
  sent.length = 0;
  down = false;
  await t.store.activities.deleteMany({});
  await t.store.registrations.deleteMany({});
});

const queue = () =>
  createActivities(t.store, readEnv({ PUBLIC_URL: 'https://exemple.test' }), { send } as Mailer, { warn: () => undefined } as never, { has: () => true });
const create = async (values: Record<string, unknown> = {}) => {
  const r = await t.admin('POST', '/api/activities', { title: 'Sortie', date: '2030-06-10', time: '09:30', place: 'Hangar', reminderDays: 2, ...values });
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  return r.body as { _id: string };
};
const register = (activityId: string, email: string, extra: Record<string, unknown> = {}) =>
  t.store.registrations.insertOne({ _id: email, activityId, name: email, email, status: 'confirmed', lang: 'fr', token: 'x', createdAt: '2030-06-01T12:00:00.000Z', ...extra } as never);
const at = (iso: string) => new Date(`${iso}:00Z`);

describe('rappels d’activité', () => {
  it('envoie une seule fois, à partir de 8 h du jour prévu, aux seuls confirmés inscrits avant', async () => {
    const { _id } = await create();
    await register(_id, 'a@exemple.test');
    await register(_id, 'attente@exemple.test', { status: 'waiting' });
    await register(_id, 'tard@exemple.test', { createdAt: '2030-06-08T07:00:00.000Z' });
    await register(_id, 'promu@exemple.test', { confirmedAt: '2030-06-09T07:00:00.000Z' });
    const activities = queue();
    expect(await activities.remind(at('2030-06-07T12:00'))).toBe(false);
    expect(await activities.remind(at('2030-06-08T07:59'))).toBe(false);
    expect(await activities.remind(at('2030-06-08T08:00'))).toBe(true);
    expect(await activities.remind(at('2030-06-08T08:01'))).toBe(false);
    // Un redémarrage ne renvoie rien.
    expect(await queue().remind(at('2030-06-09T12:00'))).toBe(false);
    expect(sent.map((m) => m.to)).toEqual(['a@exemple.test']);
    expect(sent[0].subject).toContain('Rappel : Sortie');
    expect(sent[0].text).toContain('lundi 10 juin 2030');
    expect(sent[0].text).toContain('Heure : 09:30');
    expect(sent[0].text).toContain('Lieu : Hangar');

    // Le lien du rappel et celui de la confirmation restent valables.
    const token = /jeton=([\w-]+)/.exec(sent[0].text)![1];
    expect((await activities.byToken(token))?.email).toBe('a@exemple.test');
    expect((await t.store.registrations.findOne({ _id: 'a@exemple.test' }))?.token).toBe('x');
  });

  it('rappelle de nouveau si la date change, et rien sans réglage', async () => {
    const { _id } = await create();
    await create({ title: 'Sans rappel', reminderDays: 0 });
    await register(_id, 'a@exemple.test');
    const activities = queue();
    expect(await activities.remind(at('2030-06-08T09:00'))).toBe(true);
    await t.store.activities.updateOne({ _id }, { $set: { date: '2030-06-20' } });
    expect(await activities.remind(at('2030-06-09T09:00'))).toBe(false);
    expect(await activities.remind(at('2030-06-18T09:00'))).toBe(true);
    expect(sent).toHaveLength(2);
  });

  it('se met en pause après cinq échecs de suite', async () => {
    const { _id } = await create();
    for (let i = 0; i < 7; i++) await register(_id, `p${i}@exemple.test`);
    const activities = queue();
    down = true;
    for (let i = 0; i < 5; i++) expect(await activities.remind(at('2030-06-08T09:00'))).toBe(true);
    down = false;
    expect(await activities.remind(at('2030-06-08T09:10'))).toBe(false);
    expect(await activities.remind(at('2030-06-08T09:16'))).toBe(true);
    expect(sent).toHaveLength(1);
  });

  it('retente un rappel non parti une heure plus tard, un nombre limité de fois', async () => {
    const { _id } = await create({ date: '2030-06-10', reminderDays: 2 });
    await register(_id, 'a@exemple.test');
    const activities = queue();
    down = true;
    expect(await activities.remind(at('2030-06-08T09:00'))).toBe(true);
    down = false;
    expect(await activities.remind(at('2030-06-08T09:30'))).toBe(false);
    expect(await activities.remind(at('2030-06-08T10:00'))).toBe(true);
    expect(sent.map((m) => m.to)).toEqual(['a@exemple.test']);

    await register(_id, 'b@exemple.test');
    down = true;
    let attempts = 0;
    for (let hour = 8; hour < 24; hour++) if (await activities.remind(at(`2030-06-09T${String(hour).padStart(2, '0')}:00`))) attempts++;
    expect(attempts).toBe(6);
  });

  it('garde bon l’ancien lien d’une personne promue de la liste d’attente', async () => {
    const { _id } = await create({ capacity: 1 });
    await register(_id, 'a@exemple.test');
    const old = 'jeton-attente';
    await register(_id, 'b@exemple.test', { status: 'waiting', token: createHash('sha256').update(old).digest('hex') });
    down = true;
    const activities = queue();
    expect(await activities.cancel('a@exemple.test')).toBe(true);
    expect(await activities.byToken(old)).toMatchObject({ email: 'b@exemple.test', status: 'confirmed' });
  });

  it('refuse un délai non prévu', async () => {
    const r = await t.admin('POST', '/api/activities', { title: 'X', date: '2030-06-10', reminderDays: 3 });
    expect(r.status).toBe(400);
  });
});
