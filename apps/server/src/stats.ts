// Fréquentation, sans témoins ni adresses IP : des compteurs par jour, par page et par site de provenance.
import type { Env } from './env';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { dayIn, type StatsReport } from '@ologic/shared';
import { getSettings } from './render/context';
import type { StatDoc, Store } from './store';

const FLUSH_MS = 60_000;
const PURGE_MS = 3600_000;
/** Treize mois : de quoi comparer un mois à celui de l'année précédente. */
const KEEP_DAYS = 396;
/** Sites de provenance retenus par jour : une adresse falsifiée ne doit pas faire grossir le stockage sans fin. */
const MAX_SOURCES = 200;
const TOP = 20;
const ROBOTS = /bot|crawl|spider|slurp|curl|wget|python|http-?client|headless|monitor|preview|facebookexternalhit/i;

/** Le jour situé `n` jours avant `day` (AAAA-MM-JJ). */
const before = (day: string, n: number) => new Date(Date.parse(`${day}T12:00:00Z`) - n * 864e5).toISOString().slice(0, 10);

export function registerStats(app: FastifyInstance, store: Store, env: Pick<Env, 'publicUrl'>) {
  let pending = new Map<string, StatDoc>();
  let writing: Promise<void> = Promise.resolve();
  const own = () => (env.publicUrl ? new URL(env.publicUrl).host : '');

  function add(day: string, kind: StatDoc['kind'], key: string) {
    const _id = `${day}|${kind}|${key}`;
    const row = pending.get(_id);
    if (row) row.views++;
    else pending.set(_id, { _id, day, kind, key, views: 1 });
  }

  async function write() {
    const rows = [...pending.values()];
    pending = new Map();
    for (const { _id, day, kind, key, views } of rows) {
      if (kind === 'source' && !(await store.stats.findOne({ _id }, { projection: { _id: 1 } })) && (await store.stats.countDocuments({ day, kind })) >= MAX_SOURCES) continue;
      await store.stats.updateOne({ _id }, { $inc: { views }, $setOnInsert: { day, kind, key } }, { upsert: true });
    }
  }
  /** Les écritures se suivent : une lecture des statistiques attend celle qui est en cours. */
  const flush = () => (writing = writing.then(write).catch((e: unknown) => app.log.warn(e, 'Statistiques non enregistrées')));
  const purge = () => store.stats.deleteMany({ day: { $lt: before(dayIn(''), KEEP_DAYS) } }).catch((e: unknown) => app.log.warn(e, 'Purge des statistiques impossible'));

  /** Compte l'affichage d'une page publique à un visiteur anonyme. */
  function count(req: FastifyRequest, path: string, { statistics, timeZone }: { statistics: boolean; timeZone: string }) {
    const agent = req.headers['user-agent'] ?? '';
    if (statistics === false || req.method !== 'GET' || req.user || !agent || ROBOTS.test(agent)) return;
    if (/prefetch|prerender/i.test(`${String(req.headers['sec-purpose'] ?? '')} ${String(req.headers.purpose ?? '')}`)) return;
    const day = dayIn(timeZone);
    add(day, 'page', path);
    const referer = req.headers.referer;
    const from = referer && URL.canParse(referer) ? new URL(referer).host : '';
    // Une visite commence quand on arrive sans provenance ou depuis un autre site.
    if (from && (from === req.host || from === own())) return;
    add(day, 'visits', '');
    if (from) add(day, 'source', from.slice(0, 100));
  }

  app.get('/api/stats', { config: { access: 'lecture' } }, async (req): Promise<StatsReport> => {
    const { days } = z.object({ days: z.enum(['7', '30', '365']).default('30') }).parse(req.query);
    await flush();
    const settings = await getSettings(store);
    const today = dayIn(settings.timeZone);
    const list = Array.from({ length: Number(days) }, (_, i) => ({ day: before(today, Number(days) - 1 - i), views: 0, visits: 0 }));
    const byDay = new Map(list.map((d) => [d.day, d]));
    const totals = { page: new Map<string, number>(), source: new Map<string, number>() };
    for await (const row of store.stats.find({ day: { $gte: list[0].day } })) {
      const day = byDay.get(row.day);
      if (!day) continue;
      if (row.kind === 'visits') day.visits += row.views;
      else {
        if (row.kind === 'page') day.views += row.views;
        totals[row.kind].set(row.key, (totals[row.kind].get(row.key) ?? 0) + row.views);
      }
    }
    const top = (m: Map<string, number>) => [...m].map(([key, views]) => ({ key, views })).sort((a, b) => b.views - a.views || a.key.localeCompare(b.key)).slice(0, TOP);
    return { enabled: settings.statistics !== false, days: list, pages: top(totals.page), sources: top(totals.source) };
  });

  void purge();
  const timers = [setInterval(() => void flush(), FLUSH_MS).unref(), setInterval(() => void purge(), PURGE_MS).unref()];
  app.addHook('onClose', async () => {
    timers.forEach(clearInterval);
    await flush();
  });

  return { count };
}
export type Stats = ReturnType<typeof registerStats>;
