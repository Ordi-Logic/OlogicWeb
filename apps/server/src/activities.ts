// Inscriptions aux activités : places, liste d'attente, courriels, et leur gestion dans l'administration.
import { createHash, randomBytes } from 'node:crypto';
import type { FastifyBaseLogger, FastifyInstance } from 'fastify';
import { createT, dayIn, localActivity, newId, prefixed, secondLang, type Activity, type Lang, type Registration, type RegistrationStatus, type T } from '@ologic/shared';
import { toCsv } from './csv';
import type { Env } from './env';
import { createLock, HttpError, notFound } from './errors';
import { headerLang } from './i18n';
import { memberMail, type Mailer } from './mail';
import { getSettings } from './render/context';
import type { RegistrationDoc, Store } from './store';

/** Liste d'attente comprise : au-delà, le formulaire public ne peut plus remplir le stockage. */
const MAX_PER_ACTIVITY = 2000;
const digest = (token: string) => createHash('sha256').update(token).digest('hex');

const view = ({ _id, activityId, name, email, userId, status, createdAt }: RegistrationDoc): Registration => ({ _id, activityId, name, email, userId, status, createdAt });

export function createActivities(store: Store, env: Env, mailer: Mailer, log: FastifyBaseLogger) {
  // Une seule file : deux inscriptions simultanées ne doivent pas prendre la même place.
  const lock = createLock();

  const confirmed = (activityId: string) => store.registrations.countDocuments({ activityId, status: 'confirmed' });
  const isFull = async (a: Activity) => a.capacity > 0 && (await confirmed(a._id)) >= a.capacity;

  /** Sans attendre, et seulement avec SMTP et PUBLIC_URL : un en-tête Host falsifié détournerait le lien. */
  function send(activity: Activity, to: string, lang: Lang, write: (t: T, title: string, url: (path: string) => string) => [subject: string, text: string]) {
    if (!mailer.send || !env.publicUrl) return;
    void getSettings(store)
      .then((settings) => {
        const second = lang === secondLang(settings) ? lang : null;
        const { title } = localActivity(activity, second);
        const [subject, text] = write(createT(lang), title, (path) => env.publicUrl + prefixed(second ? `/${second}` : '', path));
        const siteName = (second && settings.translations[second]?.siteName) || settings.siteName;
        return mailer.send?.(memberMail(siteName, to, subject, text));
      })
      .catch((e: unknown) => log.warn(e, 'Courriel d’inscription non envoyé'));
  }

  const newToken = () => {
    const token = randomBytes(32).toString('base64url');
    return { token, hash: digest(token) };
  };

  const notice = (activity: Activity, to: string, lang: Lang, status: RegistrationStatus, token: string, promoted = false) =>
    send(activity, to, lang, (t, title, url) => [
      promoted ? t('Une place s’est libérée : {title}', { title }) : status === 'confirmed' ? t('Inscription confirmée : {title}', { title }) : t('Liste d’attente : {title}', { title }),
      `${promoted ? t('Une place s’est libérée : votre inscription à « {title} » est confirmée.', { title }) : status === 'confirmed' ? t('Votre inscription à « {title} » est confirmée.', { title }) : t('« {title} » est complet : vous êtes sur la liste d’attente et serez avisé si une place se libère.', { title })}\n\n${t('Détails : {url}', { url: url(`/activite/${activity._id}`) })}\n${t('Annuler l’inscription : {url}', { url: url(`/activite/annuler?jeton=${token}`) })}\n`,
    ]);

  /** À appeler dans la file : les plus anciennes inscriptions en attente prennent les places libres. */
  async function promote(activityId: string) {
    const activity = await store.activities.findOne({ _id: activityId });
    if (!activity) return;
    const settings = await getSettings(store);
    // Une activité terminée ne change plus.
    if ((activity.endDate || activity.date) < dayIn(settings.timeZone)) return;
    const waiting = await store.registrations.find({ activityId, status: 'waiting' }).sort({ createdAt: 1 }).toArray();
    for (const next of waiting) {
      if (await isFull(activity)) return;
      // L'ancien lien d'annulation est remplacé : seul son empreinte était gardée.
      const { token, hash } = newToken();
      await store.registrations.updateOne({ _id: next._id }, { $set: { status: 'confirmed', token: hash } });
      notice(activity, next.email, next.lang, 'confirmed', token, true);
    }
  }

  return {
    isFull,
    confirmed,
    fill: (activityId: string) => lock(() => promote(activityId)),

    /** L'inscription de cette personne, par son compte ou son adresse. */
    async of(activityId: string, user: { _id: string; email: string }) {
      return (await store.registrations.findOne({ activityId, userId: user._id })) ?? store.registrations.findOne({ activityId, email: user.email });
    },

    /**
     * Inscrit une adresse, une fois par activité. Le statut rendu est celui qu'aurait une nouvelle inscription, pour
     * qu'un visiteur ne puisse pas savoir si une adresse est déjà inscrite.
     */
    register(activity: Activity, who: { name: string; email: string; userId?: string }, lang: Lang): Promise<RegistrationStatus> {
      return lock(async () => {
        const status: RegistrationStatus = (await isFull(activity)) ? 'waiting' : 'confirmed';
        const known = await store.registrations.findOne({ activityId: activity._id, email: who.email });
        if (known) {
          send(activity, who.email, lang, (t, title, url) => [t('Vous êtes déjà inscrit : {title}', { title }), `${t('Une inscription à « {title} » a été demandée avec votre adresse, qui y est déjà inscrite.', { title })}\n\n${t('Détails : {url}', { url: url(`/activite/${activity._id}`) })}\n`]);
          return status;
        }
        if ((await store.registrations.countDocuments({ activityId: activity._id })) >= MAX_PER_ACTIVITY) throw new HttpError(429, 'La liste d’attente est pleine');
        const { token, hash } = newToken();
        await store.registrations.insertOne({ _id: newId(), activityId: activity._id, ...who, status, lang, token: hash, createdAt: new Date().toISOString() });
        notice(activity, who.email, lang, status, token);
        return status;
      });
    },

    byToken: async (token: string) => (token ? store.registrations.findOne({ token: digest(token) }) : null),

    /** Retire une inscription; la place libérée va à la liste d'attente. */
    cancel(id: string): Promise<boolean> {
      return lock(async () => {
        const found = await store.registrations.findOne({ _id: id });
        if (!found) return false;
        await store.registrations.deleteOne({ _id: id });
        await promote(found.activityId);
        return true;
      });
    },
  };
}
export type Activities = ReturnType<typeof createActivities>;

export function registerActivities(app: FastifyInstance, store: Store, activities: Activities) {
  const staff = { config: { access: 'ecriture' as const } };
  const listOf = async (activityId: string) => (await store.registrations.find({ activityId }).sort({ createdAt: 1 }).toArray()).map(view);

  app.get('/api/registrations/counts', { config: { access: 'lecture' } }, async () => {
    const counts: Record<string, Record<RegistrationStatus, number>> = {};
    for await (const r of store.registrations.find({}, { projection: { activityId: 1, status: 1 } }))
      (counts[r.activityId] ??= { confirmed: 0, waiting: 0 })[r.status]++;
    return counts;
  });
  app.get<{ Params: { id: string } }>('/api/activities/:id/registrations', staff, (req) => listOf(req.params.id));
  app.get<{ Params: { id: string } }>('/api/activities/:id/registrations.csv', staff, async (req, reply) => {
    if (!(await store.activities.findOne({ _id: req.params.id }))) throw notFound('Activité');
    const t = createT(headerLang(req));
    const rows = (await listOf(req.params.id)).map((r) => [r.createdAt, r.name, r.email, r.status === 'confirmed' ? t('Confirmée') : t('En attente')]);
    return reply.type('text/csv; charset=utf-8').header('content-disposition', 'attachment; filename="inscriptions.csv"').send(toCsv([[t('Date'), t('Nom'), t('Courriel'), t('Statut')], ...rows], t));
  });
  app.delete<{ Params: { id: string } }>('/api/registrations/:id', staff, async (req) => {
    if (!(await activities.cancel(req.params.id))) throw notFound('Inscription');
    return { ok: true };
  });
}
