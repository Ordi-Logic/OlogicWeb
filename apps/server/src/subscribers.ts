// Abonnés confirmés de l'infolettre, dans l'administration. L'abonnement lui-même est dans `render/newsletter.tsx`.
import type { FastifyInstance } from 'fastify';
import { createT, type Subscriber } from '@ologic/shared';
import { toCsv } from './csv';
import { notFound } from './errors';
import { headerLang } from './i18n';
import type { Store } from './store';

export function registerSubscribers(app: FastifyInstance, store: Store) {
  const admin = { config: { access: 'admin' as const } };
  // Reste accessible sans le Pro : la liste appartient au site.
  const list = async (): Promise<Subscriber[]> => {
    const out = new Set((await store.collection<{ _id: string }>('mailOptOuts').find().toArray()).map((o) => o._id));
    const active = await store.subscribers.find({ status: 'active' }).sort({ confirmedAt: -1 }).toArray();
    return active.filter((s) => !out.has(s._id)).map((s) => ({ email: s._id, lang: s.lang, confirmedAt: s.confirmedAt! }));
  };

  app.get('/api/subscribers', admin, list);

  app.get('/api/subscribers.csv', admin, async (req, reply) => {
    const t = createT(headerLang(req));
    const rows = [[t('Courriel'), t('Langue'), t('Abonné depuis')], ...(await list()).map((s) => [s.email, s.lang, s.confirmedAt.slice(0, 10)])];
    return reply.type('text/csv; charset=utf-8').header('content-disposition', 'attachment; filename="abonnes.csv"').send(toCsv(rows, t));
  });

  app.delete<{ Params: { email: string } }>('/api/subscribers/:email', admin, async (req) => {
    if (!(await store.subscribers.deleteOne({ _id: req.params.email })).deletedCount) throw notFound();
    return { ok: true };
  });
}
