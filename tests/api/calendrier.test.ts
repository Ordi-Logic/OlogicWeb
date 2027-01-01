import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApp, type TestApp } from './helpers';

let t: TestApp;
beforeAll(async () => {
  t = await startApp();
  const settings = (await t.admin('GET', '/api/settings')).body;
  await t.admin('PUT', '/api/settings', { ...settings, timeZone: 'America/Toronto', bilingual: true });
});
afterAll(async () => { await t.stop(); });

const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
const add = async (title: string, date: string, extra: object = {}) => (await t.admin('POST', '/api/activities', { title, date, ...extra })).body;
/** Lignes dépliées. */
const feed = async (url = '/calendrier.ics') => String((await t.anon('GET', url)).body).replace(/\r\n /g, '');

describe('calendrier abonnable', () => {
  it('est public et au format iCalendar', async () => {
    const res = await t.anon('GET', '/calendrier.ics');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('text/calendar; charset=utf-8');
    expect(res.body).toContain('X-WR-CALNAME:Site test\r\n');
  });

  it('convertit les heures du fuseau du site, été comme hiver', async () => {
    const year = Number(day(0).slice(0, 4)) + 1;
    const winter = await add('Hiver', `${year}-01-15`, { time: '19:00' });
    await add('Été', `${year}-07-15`, { time: '19:00', endDate: `${year}-07-16` });
    const body = await feed();
    expect(body).toContain(`UID:${winter._id}@ologicweb`);
    expect(body).toContain(`DTSTART:${year}0116T000000Z`);
    expect(body).toContain(`DTSTART:${year}0715T230000Z`);
    expect(body).toContain(`DTEND:${year}0716T230000Z`);
    expect(body).toContain(`/activite/${winter._id}`);
  });

  it('donne l’heure de fin, minuit compris', async () => {
    const year = Number(day(0).slice(0, 4)) + 1;
    await add('Soirée', `${year}-06-01`, { time: '19:00', endTime: '21:30' });
    await add('Veillée', `${year}-06-03`, { time: '20:00', endTime: '00:00' });
    const body = await feed();
    expect(body).toContain(`DTEND:${year}0602T013000Z`);
    expect(body).toContain(`DTEND:${year}0604T040000Z`);
    expect((await t.admin('POST', '/api/activities', { title: 'Envers', date: `${year}-06-05`, time: '19:00', endTime: '18:00' })).status).toBe(400);
  });

  it('laisse les heures telles quelles sans fuseau réglé', async () => {
    const settings = (await t.admin('GET', '/api/settings')).body;
    await add('Sans fuseau', day(7), { time: '18:00' });
    await t.admin('PUT', '/api/settings', { ...settings, timeZone: '' });
    expect(await feed()).toContain(`DTSTART:${day(7).replace(/-/g, '')}T180000\r\n`);
    await t.admin('PUT', '/api/settings', { ...(await t.admin('GET', '/api/settings')).body, timeZone: 'America/Toronto' });
  });

  it('garde les activités récentes, pas les anciennes, et plie les longues lignes', async () => {
    await add('Récente', day(-30));
    await add('Vieille', day(-120));
    await add('Longue', day(5), { description: 'é'.repeat(200) });
    const raw = String((await t.anon('GET', '/calendrier.ics')).body);
    for (const line of raw.split('\r\n')) expect(Buffer.byteLength(line)).toBeLessThanOrEqual(75);
    const body = await feed();
    expect(body).toContain('SUMMARY:Récente');
    expect(body).not.toContain('SUMMARY:Vieille');
    expect(body).toContain(`DESCRIPTION:${'é'.repeat(200)}`);
  });

  it('retire un événement annulé dans Google', async () => {
    const gone = await add('Annulée', day(3));
    await t.store.activities.updateOne({ _id: gone._id }, { $set: { google: { key: 'k', removed: true } } });
    expect(await feed()).not.toContain('SUMMARY:Annulée');
  });

  it('suit la langue visitée', async () => {
    await add('Souper', day(10), { translations: { en: { title: 'Supper' } } });
    const body = await feed('/en/calendrier.ics');
    expect(body).toContain('SUMMARY:Supper');
    expect(body).toContain('/en/activite/');
    expect(await feed()).toContain('SUMMARY:Souper');
  });

  it('est proposé par le bloc Agenda relié aux activités', async () => {
    const block = { id: 'a1', type: 'events', props: { source: 'activities' }, layout: { desktop: { col: 1, row: 1, span: 12, rowSpan: 1 } } };
    await t.admin('POST', '/api/posts', { title: 'Agenda', slug: 'agenda-test', status: 'published', layout: { sections: [{ id: 's', blocks: [block] }] } });
    const page = String((await t.anon('GET', '/articles/agenda-test')).body);
    expect(page).toMatch(/href="webcal:\/\/[^"]+\/calendrier\.ics"/);
  });
});
