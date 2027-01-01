// Inscriptions aux activités : places, liste d'attente, courriels, et leur gestion dans l'administration.
import { createHash, randomBytes } from 'node:crypto';
import type { FastifyBaseLogger, FastifyInstance } from 'fastify';
import { z } from 'zod';
import { createT, dayIn, headCount, localActivity, MAX_REPEATS, moveActivity, newId, prefixed, secondLang, zActivity, zEmail, type Activity, type AttendanceActivity, type AttendancePerson, type AttendanceSheet, type FieldValues, type Lang, type Registration, type RegistrationStatus, type T } from '@ologic/shared';
import { toCsv } from './csv';
import type { Env } from './env';
import { createLock, HttpError, notFound } from './errors';
import { headerLang } from './i18n';
import type { License } from './license';
import { memberMail, type Mailer } from './mail';
import { getSettings } from './render/context';
import type { RegistrationDoc, Store } from './store';

// Un total, ou un écart : à plusieurs portes, « une personne de plus » ne doit pas dépendre d'un écran périmé.
const zAttended = z.union([
  z.object({ attended: z.number().int().min(0, 'Nombre de personnes invalide').max(50, 'Nombre de personnes invalide') }),
  z.object({ add: z.number().int().min(-50).max(50) }),
], 'Nombre de personnes invalide');
const zWalkIn = z.object({
  name: z.string().trim().min(1, 'Nom requis').max(200),
  email: z.union([z.literal(''), zEmail]).default(''),
  persons: z.number().int().min(1, 'Nombre de personnes invalide').max(50, 'Nombre de personnes invalide').default(1),
});
const zRepeat = z.object({ dates: z.array(z.iso.date('Date invalide')).min(1).max(MAX_REPEATS) });

/** Liste d'attente comprise : au-delà, le formulaire public ne peut plus remplir le stockage. */
const MAX_PER_ACTIVITY = 2000;
const digest = (token: string) => createHash('sha256').update(token).digest('hex');
/** Heure du site à partir de laquelle les rappels partent : pas de courriel en pleine nuit. */
const REMINDER_HOUR = 8;
/** Après autant d'échecs de suite, les rappels attendent : une panne SMTP n'en fait pas perdre davantage. */
const MAX_FAILURES = 5;
const FAILURE_PAUSE = 15 * 60_000;
/** Un rappel non parti est retenté à ce rythme, puis abandonné. */
const RETRY_DELAY = 3600_000;
const MAX_ATTEMPTS = 6;
const addDays = (day: string, days: number) => new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

const view = ({ _id, activityId, name, email, phone, note, persons, answers, userId, status, createdAt, attended, attendedAt, attendedBy, walkIn }: RegistrationDoc): Registration => ({ _id, activityId, name, email, phone, note, persons, answers, userId, status, createdAt, attended, attendedAt, attendedBy, walkIn });

/** Ni notes ni réponses au formulaire : la porte n'en a pas besoin. */
export const attendancePerson = ({ _id, name, email, status, walkIn, persons = 1, attended = 0 }: RegistrationDoc): AttendancePerson => ({ _id, name, email, status, walkIn, persons, attended });
const attendanceActivity = ({ _id, title, date, endDate, time, endTime, place }: Activity, list: Pick<RegistrationDoc, 'status' | 'persons' | 'attended' | 'walkIn'>[]): AttendanceActivity => ({
  _id, title, date, endDate, time, endTime, place,
  registered: headCount(list.filter((r) => r.status === 'confirmed' && !r.walkIn)),
  present: list.reduce((n, r) => n + (r.attended ?? 0), 0),
});

export function createActivities(store: Store, env: Env, mailer: Mailer, log: FastifyBaseLogger, license: Pick<License, 'has'>) {
  // Une seule file : deux inscriptions simultanées ne doivent pas prendre la même place.
  const lock = createLock();

  /** Personnes confirmées, et non inscriptions. */
  const confirmed = async (activityId: string) => headCount(await store.registrations.find({ activityId, status: 'confirmed' }, { projection: { persons: 1 } }).toArray());
  const isFull = async (a: Activity) => a.capacity > 0 && (await confirmed(a._id)) >= a.capacity;
  /** Un groupe n'est jamais divisé : il entre au complet ou attend. */
  const fits = async (a: Activity, persons: number) => !a.capacity || (await confirmed(a._id)) + persons <= a.capacity;

  type Write = (t: T, title: string, url: (path: string) => string, local: Activity) => [subject: string, text: string];

  /** Seulement avec SMTP et PUBLIC_URL : un en-tête Host falsifié détournerait le lien. */
  async function deliver(activity: Activity, to: string, lang: Lang, write: Write) {
    if (!mailer.send || !env.publicUrl) return;
    const settings = await getSettings(store);
    const second = lang === secondLang(settings) ? lang : null;
    const local = localActivity(activity, second);
    const [subject, text] = write(createT(lang), local.title, (path) => env.publicUrl + prefixed(second ? `/${second}` : '', path), local);
    const siteName = (second && settings.translations[second]?.siteName) || settings.siteName;
    await mailer.send(memberMail(siteName, to, subject, text));
  }

  /** Sans attendre l'envoi. */
  const send = (activity: Activity, to: string, lang: Lang, write: Write) =>
    void deliver(activity, to, lang, write).catch((e: unknown) => log.warn(e, 'Courriel d’inscription non envoyé'));

  const newToken = () => {
    const token = randomBytes(32).toString('base64url');
    return { token, hash: digest(token) };
  };

  /** Page du code d'entrée, pour une place confirmée; les présences font partie du Pro. */
  const ticket = (t: T, url: (path: string) => string, token: string) =>
    (license.has('activities-pro') ? `${t('Votre code d’entrée : {url}', { url: url(`/activite/billet?jeton=${token}`) })}\n` : '');

  const notice = (activity: Activity, to: string, lang: Lang, status: RegistrationStatus, token: string, persons = 1, promoted = false) =>
    send(activity, to, lang, (t, title, url) => [
      promoted ? t('Une place s’est libérée : {title}', { title }) : status === 'confirmed' ? t('Inscription confirmée : {title}', { title }) : t('Liste d’attente : {title}', { title }),
      `${promoted ? t('Une place s’est libérée : votre inscription à « {title} » est confirmée.', { title }) : status === 'confirmed' ? t('Votre inscription à « {title} » est confirmée.', { title }) : t('« {title} » est complet : vous êtes sur la liste d’attente et serez avisé si une place se libère.', { title })}\n${persons > 1 ? `${t('Nombre de personnes : {n}', { n: persons })}\n` : ''}\n${t('Détails : {url}', { url: url(`/activite/${activity._id}`) })}\n${t('Annuler l’inscription : {url}', { url: url(`/activite/annuler?jeton=${token}`) })}\n${status === 'confirmed' ? ticket(t, url, token) : ''}`,
    ]);

  /** À appeler dans la file : les places libres vont aux plus anciennes inscriptions en attente qui y entrent. */
  async function promote(activityId: string) {
    const activity = await store.activities.findOne({ _id: activityId });
    if (!activity || activity.google?.removed) return;
    const settings = await getSettings(store);
    // Une activité terminée ne change plus.
    if ((activity.endDate || activity.date) < dayIn(settings.timeZone)) return;
    const waiting = await store.registrations.find({ activityId, status: 'waiting' }).sort({ createdAt: 1 }).toArray();
    for (const next of waiting) {
      if (!(await fits(activity, next.persons ?? 1))) continue;
      // Seules les empreintes sont gardées : l'ancien lien d'annulation le reste aussi, au cas où l'avis ne partirait pas.
      const { token, hash } = newToken();
      await store.registrations.updateOne({ _id: next._id }, { $set: { status: 'confirmed', token: hash, reminderToken: next.token, confirmedAt: new Date().toISOString() } });
      notice(activity, next.email, next.lang, 'confirmed', token, next.persons, true);
    }
  }

  let failures = 0;
  let pausedUntil = 0;

  /** La prochaine inscription à rappeler. Rien pour qui s'est inscrit, ou a obtenu sa place, une fois la période commencée. */
  async function nextReminder(today: string, timeZone: string, now: Date) {
    const upcoming = await store.activities.find({ reminderDays: { $gt: 0 }, date: { $gte: today } }).sort({ date: 1 }).toArray();
    for (const activity of upcoming) {
      if (activity.google?.removed) continue;
      const opens = addDays(activity.date, -activity.reminderDays);
      if (today < opens) continue;
      const found = await store.registrations.find({ activityId: activity._id, status: 'confirmed', remindedFor: { $ne: activity.date } }).sort({ createdAt: 1 }).toArray();
      const waiting = (r: RegistrationDoc) => r.reminderRetry?.date === activity.date && r.reminderRetry.at > now.toISOString();
      const registration = found.find((r) => r.email && !waiting(r) && dayIn(timeZone, new Date(r.confirmedAt ?? r.createdAt)) < opens);
      if (registration) return { activity, registration };
    }
    return null;
  }

  /** Envoie au plus un rappel et dit si c'est fait. L'inscription est marquée avant : aucun doublon après un redémarrage. */
  async function remind(now = new Date()): Promise<boolean> {
    if (!license.has('activities-pro') || !mailer.send || !env.publicUrl || now.getTime() < pausedUntil) return false;
    const { timeZone } = await getSettings(store);
    const hour = Number(new Intl.DateTimeFormat('en-CA', { hour: 'numeric', hourCycle: 'h23', timeZone: timeZone || undefined }).format(now));
    if (hour < REMINDER_HOUR) return false;
    const due = await nextReminder(dayIn(timeZone, now), timeZone, now);
    if (!due) return false;
    const { activity, registration } = due;
    const { token, hash } = newToken();
    // L'empreinte du lien de confirmation reste : les deux liens annulent.
    const claimed = await store.registrations.findOneAndUpdate(
      { _id: registration._id, status: 'confirmed', remindedFor: { $ne: activity.date } },
      { $set: { remindedFor: activity.date, reminderToken: hash } },
      { returnDocument: 'after' },
    );
    if (!claimed) return false;
    try {
      await deliver(activity, claimed.email, claimed.lang, (t, title, url, local) => {
        const day = (date: string) => new Date(`${date}T00:00:00Z`).toLocaleDateString(`${claimed.lang}-CA`, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });
        const details = [
          t('Date : {date}', { date: local.endDate && local.endDate !== local.date ? `${day(local.date)} – ${day(local.endDate)}` : day(local.date) }),
          local.time && t('Heure : {time}', { time: local.endTime ? `${local.time} – ${local.endTime}` : local.time }),
          local.place && t('Lieu : {place}', { place: local.place }),
          (claimed.persons ?? 1) > 1 && t('Nombre de personnes : {n}', { n: claimed.persons! }),
        ].filter(Boolean).join('\n');
        return [
          t('Rappel : {title}', { title }),
          `${t('Petit rappel de votre inscription à « {title} ».', { title })}\n\n${details}\n\n${t('Détails : {url}', { url: url(`/activite/${activity._id}`) })}\n${t('Annuler l’inscription : {url}', { url: url(`/activite/annuler?jeton=${token}`) })}\n${ticket(t, url, token)}`,
        ];
      });
      failures = 0;
    } catch (e) {
      log.warn(e, 'Rappel d’activité non envoyé');
      const count = (claimed.reminderRetry?.date === activity.date ? claimed.reminderRetry.count : 0) + 1;
      if (count < MAX_ATTEMPTS)
        await store.registrations.updateOne({ _id: claimed._id }, { $set: { remindedFor: '', reminderRetry: { date: activity.date, count, at: new Date(now.getTime() + RETRY_DELAY).toISOString() } } });
      if (++failures >= MAX_FAILURES) {
        failures = 0;
        pausedUntil = now.getTime() + FAILURE_PAUSE;
      }
    }
    return true;
  }

  return {
    /** Questions ajoutées, groupes, rappels et répétition. */
    pro: () => license.has('activities-pro'),
    remind,
    isFull,
    confirmed,
    fill: (activityId: string) => lock(() => promote(activityId)),

    /**
     * L'événement n'est plus dans Google Agenda : l'activité disparaît, sauf si des personnes y sont inscrites.
     * Faux si elle était déjà annulée et le reste.
     */
    retire(activity: Activity): Promise<boolean> {
      return lock(async () => {
        if (!(await store.registrations.countDocuments({ activityId: activity._id }))) {
          await store.activities.deleteOne({ _id: activity._id });
          return true;
        }
        if (activity.google?.removed) return false;
        await store.activities.updateOne({ _id: activity._id }, { $set: { google: { key: activity.google!.key, removed: true }, open: false, updatedAt: new Date().toISOString() } });
        return true;
      });
    },

    /** L'inscription de cette personne, par son compte ou son adresse. */
    async of(activityId: string, user: { _id: string; email: string }) {
      return (await store.registrations.findOne({ activityId, userId: user._id })) ?? store.registrations.findOne({ activityId, email: user.email });
    },

    /**
     * Inscrit une adresse, une fois par activité. Le statut rendu est celui qu'aurait une nouvelle inscription, pour
     * qu'un visiteur ne puisse pas savoir si une adresse est déjà inscrite.
     */
    register(activity: Activity, who: { name: string; email: string; phone?: string; note?: string; persons?: number; answers?: FieldValues; userId?: string }, lang: Lang): Promise<RegistrationStatus> {
      return lock(async () => {
        const status: RegistrationStatus = (await fits(activity, who.persons ?? 1)) ? 'confirmed' : 'waiting';
        const known = await store.registrations.findOne({ activityId: activity._id, email: who.email });
        if (known) {
          send(activity, who.email, lang, (t, title, url) => [t('Vous êtes déjà inscrit : {title}', { title }), `${t('Une inscription à « {title} » a été demandée avec votre adresse, qui y est déjà inscrite.', { title })}\n\n${t('Détails : {url}', { url: url(`/activite/${activity._id}`) })}\n`]);
          return status;
        }
        if ((await store.registrations.countDocuments({ activityId: activity._id })) >= MAX_PER_ACTIVITY) throw new HttpError(429, 'La liste d’attente est pleine');
        const { token, hash } = newToken();
        await store.registrations.insertOne({ _id: newId(), activityId: activity._id, ...who, status, lang, token: hash, createdAt: new Date().toISOString() });
        notice(activity, who.email, lang, status, token, who.persons);
        return status;
      });
    },

    byToken: async (token: string) =>
      token ? ((await store.registrations.findOne({ token: digest(token) })) ?? store.registrations.findOne({ reminderToken: digest(token) })) : null,

    /** Note combien de personnes sont venues. Une personne en attente qui se présente est admise. */
    attend(activityId: string, id: string, change: { attended: number } | { add: number }, by: string): Promise<AttendancePerson> {
      return lock(async () => {
        const found = await store.registrations.findOne({ _id: id, activityId });
        if (!found) throw notFound('Inscription');
        const persons = found.persons ?? 1;
        const attended = 'add' in change ? Math.min(persons, Math.max(0, (found.attended ?? 0) + change.add)) : change.attended;
        if (attended > persons) throw new HttpError(400, 'Nombre de personnes invalide');
        const next = await store.registrations.findOneAndUpdate(
          { _id: id },
          { $set: { attended, attendedAt: new Date().toISOString(), attendedBy: by, ...(attended > 0 && { status: 'confirmed' as const }) } },
          { returnDocument: 'after' },
        );
        return attendancePerson(next!);
      });
    },

    /** Personne venue sans s'être inscrite : ajoutée même si l'activité est complète, sans courriel. */
    walkIn(activity: Activity, who: { name: string; email: string; persons: number }, by: string, lang: Lang): Promise<AttendancePerson> {
      return lock(async () => {
        if (who.email && (await store.registrations.findOne({ activityId: activity._id, email: who.email }))) throw new HttpError(409, 'Cette adresse est déjà inscrite : cochez-la dans la liste.');
        if ((await store.registrations.countDocuments({ activityId: activity._id })) >= MAX_PER_ACTIVITY) throw new HttpError(429, 'La liste d’attente est pleine');
        const now = new Date().toISOString();
        const doc: RegistrationDoc = { _id: newId(), activityId: activity._id, ...who, status: 'confirmed', lang, createdAt: now, walkIn: true, attended: who.persons, attendedAt: now, attendedBy: by };
        await store.registrations.insertOne(doc);
        return attendancePerson(doc);
      });
    },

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
  const staff = { config: { access: 'activites' as const } };
  const listOf = async (activityId: string) => (await store.registrations.find({ activityId }).sort({ createdAt: 1 }).toArray()).map(view);

  // Deux demandes simultanées ne doivent pas créer la même série deux fois.
  const series = createLock();

  /** Copies d'une activité à d'autres dates, sans ses inscriptions. Une activité de même titre, date et heure n'est pas doublée. */
  app.post<{ Params: { id: string } }>('/api/activities/:id/repeat', { config: { access: 'activites', feature: 'activities-pro' } }, async (req) => {
    const { dates } = zRepeat.parse(req.body);
    return series(async () => {
      const source = await store.activities.findOne({ _id: req.params.id });
      if (!source) throw notFound('Activité');
      if (source.google) throw new HttpError(409, 'Cette activité vient de Google Agenda : répétez-la là-bas.');
      if (dates.some((d) => d <= source.date)) throw new HttpError(400, 'Les dates doivent suivre celle de l’activité');
      const now = new Date().toISOString();
      // Toutes validées avant la première écriture.
      const copies = [...new Set(dates)].sort().map((date) => zActivity.parse({ ...moveActivity(zActivity.parse(source), date), _id: newId(), createdAt: now, updatedAt: now }));
      let created = 0;
      for (const copy of copies) {
        if (await store.activities.findOne({ title: copy.title, date: copy.date, time: copy.time })) continue;
        await store.activities.insertOne(copy);
        created++;
      }
      return { created, skipped: copies.length - created };
    });
  });

  app.get('/api/registrations/counts', { config: { access: ['lecture', 'activites'] } }, async () => {
    const counts: Record<string, Record<RegistrationStatus, number>> = {};
    for await (const r of store.registrations.find({}, { projection: { activityId: 1, status: 1, persons: 1 } }))
      (counts[r.activityId] ??= { confirmed: 0, waiting: 0 })[r.status] += r.persons ?? 1;
    return counts;
  });
  app.get<{ Params: { id: string } }>('/api/activities/:id/registrations', staff, (req) => listOf(req.params.id));
  app.get<{ Params: { id: string } }>('/api/activities/:id/registrations.csv', staff, async (req, reply) => {
    const activity = await store.activities.findOne({ _id: req.params.id });
    if (!activity) throw notFound('Activité');
    const fields = activity.fields ?? [];
    const t = createT(headerLang(req));
    const rows = (await listOf(req.params.id)).map((r) => [r.createdAt, r.name, r.email, r.phone ?? '', r.persons ?? 1, r.note ?? '', ...fields.map((f) => r.answers?.[f.name]), r.status === 'confirmed' ? t('Confirmée') : t('En attente')]);
    return reply.type('text/csv; charset=utf-8').header('content-disposition', 'attachment; filename="inscriptions.csv"').send(toCsv([[t('Date'), t('Nom'), t('Courriel'), t('Téléphone'), t('Personnes'), t('Note'), ...fields.map((f) => f.label), t('Statut')], ...rows], t));
  });
  /* ---------- Présences ---------- */
  const attendance = { config: { access: 'presences' as const, feature: 'activities-pro' as const } };
  const today = async () => dayIn((await getSettings(store)).timeZone);
  const activityOf = async (id: string) => {
    const activity = await store.activities.findOne({ _id: id });
    if (!activity) throw notFound('Activité');
    return activity;
  };
  /**
   * Avec inscription ouverte ou des personnes inscrites. Celles d'aujourd'hui, puis les prochaines, puis les passées
   * de la plus récente à la plus ancienne.
   */
  app.get('/api/attendance', attendance, async () => {
    const day = await today();
    const registrations = await store.registrations.find({}, { projection: { activityId: 1, status: 1, persons: 1, attended: 1, walkIn: 1 } }).toArray();
    const byActivity = Map.groupBy(registrations, (r) => r.activityId);
    const list = (await store.activities.find().sort({ date: 1 }).toArray()).filter((a) => !a.google?.removed && (a.open || byActivity.has(a._id)));
    const over = list.filter((a) => (a.endDate || a.date) < day).reverse();
    return [...list.filter((a) => (a.endDate || a.date) >= day), ...over].map((a) => attendanceActivity(a, byActivity.get(a._id) ?? []));
  });
  app.get<{ Params: { id: string } }>('/api/attendance/:id', attendance, async (req): Promise<AttendanceSheet> => {
    const activity = await activityOf(req.params.id);
    const found = await store.registrations.find({ activityId: activity._id }).toArray();
    return {
      activity: attendanceActivity(activity, found),
      started: activity.date <= (await today()),
      people: found.map(attendancePerson).sort((a, b) => a.name.localeCompare(b.name, 'fr')),
    };
  });
  app.post<{ Params: { id: string } }>('/api/attendance/:id', attendance, async (req) => {
    const who = zWalkIn.parse(req.body);
    const activity = await activityOf(req.params.id);
    if (activity.date > (await today())) throw new HttpError(409, 'Les personnes sans inscription s’ajoutent à partir du jour de l’activité.');
    return activities.walkIn(activity, who, req.user!.name, headerLang(req));
  });
  app.put<{ Params: { id: string; registration: string } }>('/api/attendance/:id/:registration', attendance, async (req) =>
    activities.attend(req.params.id, req.params.registration, zAttended.parse(req.body), req.user!.name));
  // Une erreur à la porte : seul un ajout sur place s'efface ici.
  app.delete<{ Params: { id: string; registration: string } }>('/api/attendance/:id/:registration', attendance, async (req) => {
    const found = await store.registrations.findOne({ _id: req.params.registration, activityId: req.params.id, walkIn: true });
    if (!found || !(await activities.cancel(found._id))) throw notFound('Inscription');
    return { ok: true };
  });

  app.delete<{ Params: { id: string } }>('/api/registrations/:id', staff, async (req) => {
    if (!(await activities.cancel(req.params.id))) throw notFound('Inscription');
    return { ok: true };
  });
}
