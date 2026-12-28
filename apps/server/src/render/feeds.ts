// Ce qui se suit hors du site : calendrier des activités.
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { calendar, vevent } from '@ologic/blocks';
import { dayIn, localActivity, localSettings, prefixed, secondLang } from '@ologic/shared';
import type { Store } from '../store';
import { getSettings } from './context';

/** Les activités terminées restent ce nombre de jours dans le calendrier. */
const PAST_DAYS = 90;

export function registerFeeds(app: FastifyInstance, store: Store, base: (req: FastifyRequest) => string) {
  /** Réglages, langue et adresses de la version du site demandée. */
  async function site(req: FastifyRequest) {
    const settings = await getSettings(store);
    const second = req.raw.olLang && req.raw.olLang === secondLang(settings) ? req.raw.olLang : null;
    const local = second ? localSettings(settings, second) : settings;
    return { settings, second, local, address: (path: string) => base(req) + prefixed(second ? `/${second}` : '', path) };
  }

  app.get('/calendrier.ics', async (req, reply) => {
    const { second, local, address } = await site(req);
    const since = dayIn(local.timeZone, new Date(Date.now() - PAST_DAYS * 86_400_000));
    const events = (await store.activities.find().sort({ date: 1 }).toArray())
      .filter((a) => !a.google?.removed && (a.endDate || a.date) >= since)
      .flatMap((a) => vevent(localActivity(a, second), { uid: a._id, stamp: a.updatedAt, timeZone: local.timeZone, url: address(`/activite/${a._id}`) }));
    return reply.type('text/calendar; charset=utf-8').header('cache-control', 'no-cache').send(calendar(events, local.siteName));
  });
}
