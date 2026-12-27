import { repeatDates } from '@ologic/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApp, type TestApp } from './helpers';

let t: TestApp;
beforeAll(async () => void (t = await startApp()));
afterAll(() => t.stop());

const create = async (values: Record<string, unknown>) => (await t.admin('POST', '/api/activities', { title: 'Rencontre', date: '2030-12-20', ...values })).body as { _id: string };
const all = async (title: string) => ((await t.admin('GET', '/api/activities')).body as Record<string, unknown>[]).filter((a) => a.title === title).sort((a, b) => String(a.date).localeCompare(String(b.date)));
const repeat = (id: string, dates: unknown, as = t.admin) => as('POST', `/api/activities/${id}/repeat`, { dates });

describe('activités répétées', () => {
  it('calcule les dates, d’un mois et d’une année à l’autre', () => {
    expect(repeatDates('2030-12-20', 7, '2031-01-10')).toEqual(['2030-12-27', '2031-01-03', '2031-01-10']);
    expect(repeatDates('2030-12-20', 14, '2031-01-17', '2031-01-04')).toEqual(['2031-01-17']);
    expect(repeatDates('2030-01-01', 7, '2040-01-01')).toHaveLength(52);
    expect(repeatDates('2030-01-01', 7, '')).toEqual([]);
  });

  it('copie les réglages et décale les autres dates, sans les inscriptions ni doublon', async () => {
    const source = await create({ endDate: '2030-12-21', deadline: '2030-12-18', time: '18:30', place: 'Hangar', capacity: 12, maxPersons: 3, access: 'public', reminderDays: 2 });
    await t.store.registrations.insertOne({ _id: 'r', activityId: source._id, name: 'A', email: 'a@exemple.test', status: 'confirmed', lang: 'fr', createdAt: new Date().toISOString() });
    expect((await repeat(source._id, ['2031-01-03', '2030-12-27'])).body).toEqual({ created: 2, skipped: 0 });
    expect((await repeat(source._id, ['2030-12-27', '2031-01-10'])).body).toEqual({ created: 1, skipped: 1 });
    const list = await all('Rencontre');
    expect(list.map((a) => [a.date, a.endDate, a.deadline])).toEqual([
      ['2030-12-20', '2030-12-21', '2030-12-18'],
      ['2030-12-27', '2030-12-28', '2030-12-25'],
      ['2031-01-03', '2031-01-04', '2031-01-01'],
      ['2031-01-10', '2031-01-11', '2031-01-08'],
    ]);
    expect(list[1]).toMatchObject({ time: '18:30', place: 'Hangar', capacity: 12, maxPersons: 3, access: 'public', reminderDays: 2 });
    expect(await t.store.registrations.countDocuments({})).toBe(1);
  });

  it('ne crée rien avec une date invalide ou antérieure, ni au niveau lecture', async () => {
    const source = await create({ title: 'Seule' });
    for (const dates of [['2030-12-27', 'demain'], ['2030-12-27', '2030-12-20'], []]) expect((await repeat(source._id, dates)).status).toBe(400);
    expect((await repeat('absente', ['2030-12-27'])).status).toBe(404);
    expect((await repeat(source._id, ['2030-12-27'], await t.addUser('lecture'))).status).toBe(403);
    expect(await all('Seule')).toHaveLength(1);
  });
});
