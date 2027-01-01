import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Activity, CalendarStatus } from '@ologic/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startApp, type TestApp } from './helpers';

let feed = '';
let status = 200;
const server = createServer((_req, res) => res.writeHead(status, { 'content-type': 'text/calendar' }).end(feed));
let t: TestApp;
let url = '';

beforeAll(async () => {
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/agenda/secret-abc.ics`;
  t = await startApp({ API_ALLOW_PRIVATE_HOSTS: '127.0.0.1' });
  await t.admin('PUT', '/api/settings', { ...((await t.admin('GET', '/api/settings')).body as object), timeZone: 'America/Toronto' });
});
afterAll(async () => {
  await t.stop();
  server.close();
});
beforeEach(async () => {
  status = 200;
  await t.store.activities.deleteMany({});
  await t.store.registrations.deleteMany({});
});

/** Jour à venir `n`, en `AAAA-MM-JJ` puis compact. */
const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const ymd = (n: number) => day(n).replaceAll('-', '');

const event = (uid: string, lines: string[]) => ['BEGIN:VEVENT', `UID:${uid}`, ...lines, 'END:VEVENT'].join('\r\n');
const meeting = (uid: string, n: number, extra: string[] = [], title = 'Rencontre') => event(uid, [`DTSTART;TZID=America/Toronto:${ymd(n)}T190000`, `DTEND;TZID=America/Toronto:${ymd(n)}T210000`, `SUMMARY:${title}`, ...extra]);
const ZONE = ['BEGIN:VTIMEZONE', 'TZID:America/Toronto', 'BEGIN:STANDARD', 'DTSTART:19701101T020000', 'RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU', 'TZOFFSETFROM:-0400', 'TZOFFSETTO:-0500', 'END:STANDARD', 'BEGIN:DAYLIGHT', 'DTSTART:19700308T020000', 'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU', 'TZOFFSETFROM:-0500', 'TZOFFSETTO:-0400', 'END:DAYLIGHT', 'END:VTIMEZONE'].join('\r\n');
const calendar = (...events: string[]) => ['BEGIN:VCALENDAR', 'VERSION:2.0', ZONE, ...events, 'END:VCALENDAR', ''].join('\r\n');

const list = async () => ((await t.admin('GET', '/api/activities')).body as Activity[]).sort((a, b) => a.date.localeCompare(b.date));
const publish = async (...events: string[]) => {
  feed = calendar(...events);
  return (await t.admin('POST', '/api/google-calendar/sync')).body as CalendarStatus;
};
const connect = async (...events: string[]) => {
  feed = calendar(...events);
  return (await t.admin('PUT', '/api/google-calendar', { url })).body as CalendarStatus;
};
const register = (activityId: string) => t.store.registrations.insertOne({ _id: `r-${activityId}`, activityId, name: 'A', email: 'a@exemple.test', status: 'confirmed', lang: 'fr', createdAt: new Date().toISOString() });

describe('import de Google Agenda', () => {
  it('crée des activités fermées, sans rien doubler ni renvoyer l’adresse', async () => {
    const events = [meeting('a', 10, ['LOCATION:Hangar', 'DESCRIPTION:<p>Apportez <b>gants</b> &amp\\; tuque.</p><p>Merci</p>'])];
    const first = await connect(...events);
    expect(first).toMatchObject({ configured: true, error: '', result: { created: 1, updated: 0, removed: 0 } });
    expect((await publish(...events)).result).toEqual({ created: 0, updated: 0, removed: 0 });
    expect(await list()).toEqual([expect.objectContaining({ title: 'Rencontre', date: day(10), endDate: '', time: '19:00', endTime: '21:00', place: 'Hangar', description: 'Apportez gants & tuque.\nMerci', open: false, access: 'members', google: { key: 'a', removed: false } })]);
    expect(JSON.stringify((await t.admin('GET', '/api/google-calendar')).body)).not.toContain('secret-abc');
    expect((await t.admin('GET', '/api/data/google')).status).toBe(404);
  });

  it('lit les journées entières, les heures UTC, et ignore le privé, l’annulé et le passé', async () => {
    await connect(
      event('jours', [`DTSTART;VALUE=DATE:${ymd(20)}`, `DTEND;VALUE=DATE:${ymd(22)}`, 'SUMMARY:Camp']),
      event('utc', [`DTSTART:${ymd(30)}T013000Z`, `DTEND:${ymd(30)}T033000Z`, 'SUMMARY:Tard']),
      meeting('prive', 5, ['CLASS:PRIVATE']),
      meeting('annule', 6, ['STATUS:CANCELLED']),
      meeting('passe', -5),
      meeting('loin', 500),
    );
    expect((await list()).map((a) => [a.title, a.date, a.endDate, a.time])).toEqual([
      ['Camp', day(20), day(21), ''],
      // 1 h 30 en temps universel, la veille au soir à Toronto.
      ['Tard', day(29), '', expect.stringMatching(/^2[01]:30$/)],
    ]);
  });

  it('importe l’heure de fin, jusqu’à minuit et sur plusieurs jours', async () => {
    const timed = (uid: string, start: string, end: string) => event(uid, [`DTSTART;TZID=America/Toronto:${start}`, `DTEND;TZID=America/Toronto:${end}`, `SUMMARY:${uid}`]);
    await connect(
      timed('minuit', `${ymd(10)}T200000`, `${ymd(11)}T000000`),
      timed('nuit', `${ymd(12)}T220000`, `${ymd(13)}T020000`),
      timed('sans durée', `${ymd(14)}T190000`, `${ymd(14)}T190000`),
      event('journée', [`DTSTART;VALUE=DATE:${ymd(20)}`, `DTEND;VALUE=DATE:${ymd(21)}`, 'SUMMARY:journée']),
    );
    expect((await list()).map((a) => [a.title, a.endDate, a.time, a.endTime])).toEqual([
      ['minuit', '', '20:00', '00:00'],
      ['nuit', day(13), '22:00', '02:00'],
      ['sans durée', '', '19:00', ''],
      ['journée', '', '', ''],
    ]);
  });

  it('ajoute l’heure de fin à une activité déjà importée', async () => {
    await connect(meeting('a', 10));
    // Comme une activité importée avant que l'heure de fin existe.
    const old: Partial<Activity> = (await t.store.activities.findOne({ title: 'Rencontre' }))!;
    delete old.endTime;
    await t.store.activities.replaceOne({ _id: old._id }, old as Activity);
    expect((await publish(meeting('a', 10))).result).toEqual({ created: 0, updated: 1, removed: 0 });
    expect((await list())[0].endTime).toBe('21:00');
  });

  it('prend le fuseau de l’agenda quand le site n’en a pas', async () => {
    const settings = (await t.admin('GET', '/api/settings')).body as object;
    await t.admin('PUT', '/api/settings', { ...settings, timeZone: '' });
    try {
      const utc = event('utc', [`DTSTART:${ymd(30)}T170000Z`, `DTEND:${ymd(30)}T180000Z`, 'SUMMARY:Midi']);
      // Un fuseau sans heure d'été et loin de celui de toute machine : le résultat ne dépend ni du jour ni du serveur.
      await connect('X-WR-TIMEZONE:Asia/Tokyo', utc);
      expect((await list()).map((a) => [a.date, a.time, a.endTime])).toEqual([[day(31), '02:00', '03:00']]);
    } finally {
      await t.admin('PUT', '/api/settings', { ...((await t.admin('GET', '/api/settings')).body as object), timeZone: 'America/Toronto' });
    }
  });

  it('suit les changements en gardant les réglages, les traductions et les inscrits', async () => {
    await connect(meeting('a', 10));
    const [made] = await list();
    const saved = await t.admin('PUT', `/api/activities/${made._id}`, { ...made, title: 'Autre titre', google: undefined, open: true, capacity: 8, access: 'public', deadline: day(8), translations: { en: { title: 'Meeting', place: '', description: '' } } });
    expect(saved.body).toMatchObject({ title: 'Rencontre', google: { key: 'a' }, open: true });
    await register(made._id);
    expect((await publish(meeting('a', 17, ['LOCATION:Gymnase']))).result).toEqual({ created: 0, updated: 1, removed: 0 });
    expect(await list()).toEqual([expect.objectContaining({ _id: made._id, date: day(17), deadline: day(15), place: 'Gymnase', open: true, capacity: 8, access: 'public', translations: { en: expect.objectContaining({ title: 'Meeting' }) } })]);
    expect(await t.store.registrations.countDocuments({ activityId: made._id })).toBe(1);
  });

  it('supprime un événement sans inscrits, et annule celui qui en a', async () => {
    await connect(meeting('a', 10, [], 'Avec'), meeting('b', 11, [], 'Sans'));
    const [a] = await list();
    await t.admin('PUT', `/api/activities/${a._id}`, { ...a, open: true, access: 'public' });
    await register(a._id);
    expect((await publish()).result).toEqual({ created: 0, updated: 0, removed: 2 });
    expect(await list()).toEqual([expect.objectContaining({ _id: a._id, open: false, google: { key: 'a', removed: true } })]);
    // Ni rouverte, ni recomptée.
    const kept = (await list())[0];
    await t.admin('PUT', `/api/activities/${a._id}`, { ...kept, open: true });
    expect((await publish()).result).toEqual({ created: 0, updated: 0, removed: 0 });
    const page = (await t.anon('GET', `/activite/${a._id}`)).body as string;
    expect(page).toContain('Cette activité est annulée.');
    expect(page).not.toContain('<form');
    expect((await t.anon('POST', `/activite/${a._id}`, { name: 'B', email: 'b@exemple.test' })).status).toBe(409);
    // L'événement revient : l'activité aussi, inscriptions fermées.
    expect((await publish(meeting('a', 10, [], 'Avec'))).result).toEqual({ created: 0, updated: 1, removed: 0 });
    expect((await list())[0].google).toEqual({ key: 'a', removed: false });
  });

  it('fait une activité par date d’une récurrence, avec ses exceptions', async () => {
    const series = (...exceptions: string[]) => [meeting('s', 7, ['RRULE:FREQ=WEEKLY;COUNT=4', `EXDATE;TZID=America/Toronto:${ymd(14)}T190000`]), ...exceptions];
    await connect(...series());
    expect((await list()).map((a) => [a.date, a.time])).toEqual([[day(7), '19:00'], [day(21), '19:00'], [day(28), '19:00']]);
    const third = (await list())[1];
    await register(third._id);
    await publish(...series(meeting('s', 22, [`RECURRENCE-ID;TZID=America/Toronto:${ymd(21)}T190000`], 'Déplacée')));
    expect((await list()).map((a) => [a.date, a.title])).toEqual([[day(7), 'Rencontre'], [day(22), 'Déplacée'], [day(28), 'Rencontre']]);
    expect((await list())[1]._id).toBe(third._id);
  });

  it('rattache une activité saisie à la main, ou dont Google a remplacé l’identifiant', async () => {
    const own = (await t.admin('POST', '/api/activities', { title: 'Rencontre', date: day(10), time: '19:00', capacity: 5, google: { key: 'faux' } })).body as Activity;
    expect(own.google).toBeUndefined();
    await connect(meeting('a', 10));
    expect(await list()).toEqual([expect.objectContaining({ _id: own._id, capacity: 5, open: true, google: { key: 'a', removed: false } })]);
    await register(own._id);
    await publish(meeting('nouveau', 10));
    expect(await list()).toEqual([expect.objectContaining({ _id: own._id, google: { key: 'nouveau', removed: false } })]);
    expect((await t.admin('POST', `/api/activities/${own._id}/repeat`, { dates: [day(17)] })).status).toBe(409);
  });

  it('ne change rien quand l’agenda ne peut pas être lu', async () => {
    await connect(meeting('a', 10));
    const before = await list();
    for (const broken of [calendar(meeting('b', 11)).slice(0, -20), '<html>Connexion</html>', 'BEGIN:VCALENDAR\r\nn’importe quoi\r\nEND:VCALENDAR']) {
      feed = broken;
      const result = (await t.admin('POST', '/api/google-calendar/sync')).body as CalendarStatus;
      expect(result.error).not.toBe('');
      expect(result.result).toBeNull();
    }
    status = 404;
    expect((await publish()).error).toBe('L’agenda a répondu 404');
    expect(await list()).toEqual(before);
  });

  it('retirer l’agenda rend les activités modifiables; réservé aux administrateurs', async () => {
    await connect(meeting('a', 10));
    const editor = await t.addUser('web');
    expect((await editor('GET', '/api/google-calendar')).status).toBe(403);
    expect((await editor('PUT', '/api/google-calendar', { url })).status).toBe(403);
    expect((await t.admin('PUT', '/api/google-calendar', { url: 'http://exemple.test/a.ics' })).status).toBe(400);
    expect((await t.admin('DELETE', '/api/google-calendar')).status).toBe(200);
    const [a] = await list();
    expect(a.google).toBeUndefined();
    expect((await t.admin('PUT', `/api/activities/${a._id}`, { ...a, title: 'Libre' })).body).toMatchObject({ title: 'Libre' });
    expect((await t.admin('GET', '/api/google-calendar')).body).toMatchObject({ configured: false });
  });
});
