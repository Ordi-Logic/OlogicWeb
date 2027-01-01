// Import d'un agenda Google (ou de tout agenda iCal) comme activités : lecture seule, à partir de son adresse secrète.
import type { FastifyBaseLogger, FastifyInstance } from 'fastify';
import ICAL from 'ical.js';
import sanitizeHtml from 'sanitize-html';
import { z } from 'zod';
import { dayIn, GOOGLE_FIELDS, isTimeZone, moveActivity, newId, translate, zActivity, type Activity, type CalendarStatus, type Params } from '@ologic/shared';
import type { Activities } from './activities';
import { download, hostOf } from './data/fetchJson';
import type { Env } from './env';
import { createLock, HttpError } from './errors';
import { headerLang } from './i18n';
import type { License } from './license';
import { getSettings } from './render/context';
import type { Store } from './store';

export const CALENDAR_INTERVAL = 15 * 60_000;
const MAX_BYTES = 10 * 1024 * 1024;
const TIMEOUT = 20_000;
/** Jours à venir importés, et nombre de dates au plus. */
const HORIZON = 365;
const MAX_EVENTS = 200;
/** Dates parcourues au plus dans une récurrence, depuis son début. */
const MAX_STEPS = 50_000;

type Result = NonNullable<CalendarStatus['result']>;
/** Le message est gardé en français et traduit à la lecture. */
interface Failure { message: string; params?: Params }
interface Config { _id: 'calendar'; url: string; lastSync?: string; error?: Failure | null; result?: Result | null }

type Source = Pick<Activity, (typeof GOOGLE_FIELDS)[number]>;

class SyncError extends Error {
  constructor(message: string, readonly params?: Params) {
    super(message);
  }
}

const addDays = (day: string, days: number) => new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
const pad = (n: number) => String(n).padStart(2, '0');
const lastDay = (a: { date: string; endDate?: string }) => a.endDate || a.date;

/** La description de Google Agenda peut être en HTML. */
function plainText(value: string): string {
  if (!/<\/?[a-z][^>]*>/i.test(value)) return value.trim();
  const lines = value.replace(/<br\s*\/?>|<\/(p|div|li|h[1-6])>/gi, '$&\n');
  const entities: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"' };
  return sanitizeHtml(lines, { allowedTags: [], allowedAttributes: {} }).replace(/&(amp|lt|gt|quot);/g, (e) => entities[e]).replace(/\n{3,}/g, '\n\n').trim();
}

/** Jour et heure dans le fuseau du site. Une heure sans fuseau est prise telle quelle. */
function local(time: ICAL.Time, timeZone: string, shift = 0): { day: string; time: string } {
  const wall = { day: `${time.year}-${pad(time.month)}-${pad(time.day)}`, time: `${pad(time.hour)}:${pad(time.minute)}` };
  if (time.isDate || time.zone.tzid === 'floating') return shift ? { ...wall, day: time.hour || time.minute ? wall.day : addDays(wall.day, -1) } : wall;
  const instant = new Date(time.toJSDate().getTime() + shift);
  return { day: dayIn(timeZone, instant), time: new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: timeZone || undefined }).format(instant) };
}

function toSource(event: ICAL.Event, start: ICAL.Time, end: ICAL.Time, timeZone: string): Source {
  const from = local(start, timeZone);
  // La fin est exclue : une journée entière finit la veille, et une soirée qui finit à minuit ne déborde pas.
  const to = start.isDate ? addDays(local(end, timeZone).day, -1) : local(end, timeZone, -60_000).day;
  return {
    title: (event.summary ?? '').trim().slice(0, 200).trim() || '(Sans titre)',
    date: from.day,
    endDate: to > from.day ? to : '',
    time: start.isDate ? '' : from.time,
    // Sans durée, l'événement n'a pas d'heure de fin.
    endTime: start.isDate || end.compare(start) <= 0 ? '' : local(end, timeZone).time,
    place: (event.location ?? '').trim().slice(0, 200).trim(),
    description: plainText(event.description ?? '').slice(0, 2000),
  };
}

/** Ni annulé, ni privé. */
function shown(event: ICAL.Event): boolean {
  const value = (name: string) => String(event.component.getFirstPropertyValue(name) ?? '').toUpperCase();
  return value('status') !== 'CANCELLED' && !['PRIVATE', 'CONFIDENTIAL'].includes(value('class'));
}

/**
 * Les dates de l'agenda, chacune sous une clé stable : l'identifiant de l'événement, suivi pour une récurrence de la
 * date d'origine, qui ne change pas quand cette date est déplacée.
 */
export function readCalendar(text: string, siteZone: string, horizon: string): Map<string, Source> {
  // Un fichier tronqué ferait disparaître les événements manquants.
  if (!text.trimEnd().endsWith('END:VCALENDAR')) throw new SyncError('Le fichier reçu n’est pas un agenda iCal complet');
  const calendar = new ICAL.Component(ICAL.parse(text) as unknown[]);
  if (calendar.name !== 'vcalendar') throw new SyncError('Le fichier reçu n’est pas un agenda iCal complet');
  // Sans fuseau réglé sur le site, celui du serveur (souvent UTC) décalerait les heures : l'agenda annonce le sien.
  const declared = String(calendar.getFirstPropertyValue('x-wr-timezone') ?? '');
  const timeZone = siteZone || (isTimeZone(declared) ? declared : '');

  const byUid = new Map<string, { master?: ICAL.Component; exceptions: ICAL.Component[] }>();
  for (const component of calendar.getAllSubcomponents('vevent')) {
    const uid = String(component.getFirstPropertyValue('uid') ?? '');
    if (!uid || !component.getFirstPropertyValue('dtstart')) continue;
    const group = byUid.get(uid) ?? { exceptions: [] };
    byUid.set(uid, group);
    if (component.getFirstPropertyValue('recurrence-id')) group.exceptions.push(component);
    else group.master = component;
  }

  const found = new Map<string, Source>();
  const add = (key: string, event: ICAL.Event, start: ICAL.Time, end: ICAL.Time) => {
    if (shown(event)) found.set(key.slice(-600), toSource(event, start, end, timeZone));
  };
  for (const [uid, { master, exceptions }] of byUid) {
    if (!master) {
      // Invitation à une seule date d'une série.
      for (const component of exceptions) {
        const event = new ICAL.Event(component);
        add(`${uid}/${event.recurrenceId.toString()}`, event, event.startDate, event.endDate);
      }
      continue;
    }
    const event = new ICAL.Event(master, { exceptions });
    if (!event.isRecurring()) {
      add(uid, event, event.startDate, event.endDate);
      continue;
    }
    if (!shown(event)) continue;
    // Une date rapprochée peut avoir une date d'origine au-delà de l'horizon : on regarde un an plus loin.
    const stop = addDays(horizon, HORIZON);
    const iterator = event.iterator();
    let steps = 0;
    for (let next = iterator.next(); next; next = iterator.next()) {
      if (++steps > MAX_STEPS) throw new SyncError('Une récurrence de l’agenda est trop longue');
      if (local(next, timeZone).day > stop) break;
      const { item, startDate, endDate, recurrenceId } = event.getOccurrenceDetails(next);
      add(`${uid}/${recurrenceId.toString()}`, item, startDate, endDate);
    }
  }
  return found;
}

const zInput = z.object({ url: z.string().trim().min(1, 'Adresse requise').max(2000) });

export function createGoogleCalendar(store: Store, env: Env, activities: Activities, log: FastifyBaseLogger, license: Pick<License, 'has'>) {
  const col = store.collection<Config>('google');
  const lock = createLock();
  const read = () => col.findOne({ _id: 'calendar' });

  /** HTTPS, sauf vers un hôte du réseau local explicitement permis. */
  function address(value: string): URL {
    let url: URL;
    try {
      url = new URL(value.replace(/^webcal:/i, 'https:'));
    } catch {
      throw new HttpError(400, 'Adresse invalide : collez l’adresse au format iCal (https://…)');
    }
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && env.allowedPrivateHosts.includes(hostOf(url)))) throw new HttpError(400, 'Adresse invalide : collez l’adresse au format iCal (https://…)');
    return url;
  }

  async function fetchCalendar(url: string): Promise<string> {
    const { status, body } = await download(address(url), { headers: { accept: 'text/calendar' }, allowedPrivateHosts: env.allowedPrivateHosts, maxBytes: MAX_BYTES, timeout: TIMEOUT });
    if (status !== 200) throw new SyncError('L’agenda a répondu {status}', { status });
    if (!body) throw new SyncError('Agenda trop volumineux (maximum 10 Mo)');
    return body.toString('utf8');
  }

  async function apply(url: string): Promise<Result> {
    const { timeZone } = await getSettings(store);
    const today = dayIn(timeZone);
    const horizon = addDays(today, HORIZON);
    // Tout est lu avant la première écriture : une erreur ne laisse rien à moitié.
    const events = readCalendar(await fetchCalendar(url), timeZone, horizon);
    const creatable = [...events]
      .filter(([, e]) => lastDay(e) >= today && e.date <= horizon)
      .sort(([, a], [, b]) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time))
      .slice(0, MAX_EVENTS);

    // Les activités passées ne sont jamais modifiées.
    const current = (await store.activities.find().toArray()).filter((a) => lastDay(a) >= today);
    const linked = new Map(current.flatMap((a) => (a.google ? [[a.google.key, a] as const] : [])));
    const result: Result = { created: 0, updated: 0, removed: 0 };

    const update = async (activity: Activity, key: string, source: Source) => {
      const revived = activity.google?.removed;
      if (activity.google?.key === key && !revived && GOOGLE_FIELDS.every((f) => activity[f] === source[f])) return;
      const plain = zActivity.parse(activity);
      // Le dernier jour d'inscription suit un événement déplacé.
      const moved = plain.date === source.date ? plain : moveActivity(plain, source.date);
      const next = zActivity.parse({ ...moved, ...source, google: { key, removed: false }, updatedAt: new Date().toISOString() });
      // Seuls ces champs sont écrits : les réglages enregistrés entre-temps sont gardés.
      const set = Object.fromEntries([...GOOGLE_FIELDS, 'deadline', 'google', 'updatedAt'].map((f) => [f, next[f as keyof Activity]]));
      await store.activities.updateOne({ _id: activity._id }, { $set: set });
      if (revived) await activities.fill(activity._id);
      result.updated++;
    };

    for (const [key, activity] of linked) {
      const source = events.get(key);
      if (source) await update(activity, key, source);
    }

    /** Activités sans événement : saisies à la main, ou liées à un identifiant que Google a remplacé. */
    const free = new Set(current.filter((a) => !a.google || !events.has(a.google.key)));
    for (const [key, source] of creatable) {
      if (linked.has(key)) continue;
      const same = [...free].find((a) => a.title === source.title && a.date === source.date && a.time === source.time);
      if (same) {
        free.delete(same);
        await update(same, key, source);
        continue;
      }
      const now = new Date().toISOString();
      await store.activities.insertOne(zActivity.parse({ ...source, _id: newId(), open: false, google: { key, removed: false }, createdAt: now, updatedAt: now }));
      result.created++;
    }

    for (const activity of free) if (activity.google && (await activities.retire(activity))) result.removed++;
    return result;
  }

  /** Sans effet si aucun agenda n'est configuré. L'erreur est gardée pour les réglages. */
  const sync = () =>
    lock(async () => {
      const config = await read();
      if (!config) return;
      const lastSync = new Date().toISOString();
      try {
        const result = await apply(config.url);
        await col.updateOne({ _id: 'calendar' }, { $set: { lastSync, result, error: null } });
      } catch (e) {
        // Le texte d'une erreur inconnue n'est ni gardé ni journalisé : il pourrait contenir l'adresse secrète.
        const error: Failure = e instanceof SyncError ? { message: e.message, params: e.params } : { message: 'L’agenda n’a pas pu être lu' };
        log.warn(`Synchronisation de l’agenda : ${translate('fr', error.message, error.params)}`);
        await col.updateOne({ _id: 'calendar' }, { $set: { lastSync, result: null, error } });
      }
    });

  let timer: NodeJS.Timeout | undefined;
  let running: Promise<unknown> | null = null;
  const tick = () => (running ??= (license.has('google-calendar') ? sync() : Promise.resolve()).catch(() => log.error('Synchronisation de l’agenda interrompue')).finally(() => (running = null)));

  return {
    sync,
    async status(lang: Parameters<typeof translate>[0]): Promise<CalendarStatus> {
      const config = await read();
      return {
        configured: !!config,
        lastSync: config?.lastSync ?? '',
        error: config?.error ? translate(lang, config.error.message, config.error.params) : '',
        result: config?.result ?? null,
      };
    },
    async save(value: string) {
      const url = address(value).href;
      await lock(() => col.replaceOne({ _id: 'calendar' }, { _id: 'calendar', url }, { upsert: true }));
      await sync();
    },
    /** Les activités restent et redeviennent modifiables; les annulées le restent. */
    remove: () =>
      lock(async () => {
        await col.deleteOne({ _id: 'calendar' });
        for (const { google, ...a } of await store.activities.find().toArray())
          if (google && !google.removed) await store.activities.replaceOne({ _id: a._id }, { ...a, updatedAt: new Date().toISOString() });
      }),
    start(interval: number) {
      timer = setInterval(() => void tick(), interval).unref();
    },
    async stop() {
      clearInterval(timer);
      await running;
    },
  };
}
export type GoogleCalendar = ReturnType<typeof createGoogleCalendar>;

export function registerGoogleCalendar(app: FastifyInstance, calendar: GoogleCalendar) {
  const admin = { config: { access: 'admin' as const } };
  const pro = { config: { access: 'admin' as const, feature: 'google-calendar' as const } };
  app.get('/api/google-calendar', admin, (req) => calendar.status(headerLang(req)));
  app.put('/api/google-calendar', pro, async (req) => {
    await calendar.save(zInput.parse(req.body).url);
    return calendar.status(headerLang(req));
  });
  app.post('/api/google-calendar/sync', pro, async (req) => {
    await calendar.sync();
    return calendar.status(headerLang(req));
  });
  app.delete('/api/google-calendar', admin, async () => {
    await calendar.remove();
    return { ok: true };
  });
}
