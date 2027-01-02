// Courriels aux membres, aux abonnés de l'infolettre ou aux inscrits d'une activité : file d'envoi progressive et désabonnement.
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { FastifyBaseLogger, FastifyInstance } from 'fastify';
import { z } from 'zod';
import { createT, mainLang, newId, prefixed, secondLang, zEmail, type Lang, type Mailing } from '@ologic/shared';
import type { Env } from './env';
import { HttpError, notFound } from './errors';
import { headerLang } from './i18n';
import type { License } from './license';
import { memberMail, type Mail, type Mailer } from './mail';
import { getSettings } from './render/context';
import { onlinePosts } from './render/visibility';
import type { MailingDoc, Store } from './store';

/** Vingt messages à la minute : sous la limite des serveurs SMTP ordinaires. */
export const MAIL_INTERVAL = 3000;
/** Après autant d'échecs de suite, le serveur est sans doute en panne : l'envoi s'arrête et pourra reprendre. */
const MAX_FAILURES = 5;

const zMessage = z.object({ subject: z.string().trim().min(1, 'Objet requis').max(200), text: z.string().trim().min(1, 'Message requis').max(20000) });
const zAudience = z.discriminatedUnion('type', [z.object({ type: z.literal('members') }), z.object({ type: z.literal('subscribers') }), z.object({ type: z.literal('activity'), activityId: z.string().max(64) })]);

const view = ({ recipients, ...m }: MailingDoc): Mailing => ({ ...m, total: recipients.length });

/** `priority` : envois qui passent avant les courriels groupés, au même rythme; dit si un message est parti. */
export function createMailings(store: Store, env: Pick<Env, 'publicUrl'>, mailer: Mailer, log: FastifyBaseLogger, priority?: () => Promise<boolean>, license?: Pick<License, 'has'>) {
  const optOuts = store.collection<{ _id: string; createdAt: string }>('mailOptOuts');

  /** Clé des liens de désabonnement, créée au premier besoin et gardée avec la configuration SMTP. */
  async function secret() {
    const col = store.collection<{ _id: string; secret: string }>('mail');
    await col.updateOne({ _id: 'unsubscribe' }, { $setOnInsert: { secret: randomBytes(32).toString('base64url') } }, { upsert: true });
    return (await col.findOne({ _id: 'unsubscribe' }))!.secret;
  }
  const sign = async (email: string) => createHmac('sha256', await secret()).update(email).digest('base64url');
  async function signed(email: string, token: string) {
    const expected = Buffer.from(await sign(email));
    const given = Buffer.from(token);
    return given.length === expected.length && timingSafeEqual(given, expected);
  }

  const optedOut = async (email: string) => Boolean(await optOuts.findOne({ _id: email }));
  async function setOptOut(email: string, out: boolean) {
    if (out) await optOuts.updateOne({ _id: email }, { $setOnInsert: { createdAt: new Date().toISOString() } }, { upsert: true });
    else await optOuts.deleteOne({ _id: email });
  }

  /** Sans PUBLIC_URL, pas de lien de désabonnement fiable : rien ne part. */
  const ready = () => Boolean(mailer.send && env.publicUrl);

  async function recipients(audience: z.output<typeof zAudience>): Promise<MailingDoc['recipients']> {
    const main = mainLang(await getSettings(store));
    if (audience.type === 'activity') {
      const found = await store.registrations.find({ activityId: audience.activityId }).sort({ createdAt: 1 }).toArray();
      return [...new Map(found.filter((r) => r.email).map((r) => [r.email, { email: r.email, lang: r.lang }])).values()];
    }
    const out = new Set((await optOuts.find().toArray()).map((o) => o._id));
    if (audience.type === 'subscribers') {
      const subscribers = await store.subscribers.find({ status: 'active' }).sort({ _id: 1 }).toArray();
      return subscribers.filter((s) => !out.has(s._id)).map((s) => ({ email: s._id, lang: s.lang }));
    }
    const members = await store.users.find({ roles: 'membre' }).sort({ email: 1 }).toArray();
    return members.filter((u) => (u.status ?? 'active') === 'active' && !out.has(u.email)).map((u) => ({ email: u.email, lang: u.language ?? main }));
  }

  /** Le message tel qu'il part, avec la raison de l'envoi et, pour les membres, le désabonnement. */
  async function compose(m: Pick<MailingDoc, 'subject' | 'text' | 'audience' | 'activityTitle'>, to: string, lang: Lang): Promise<Mail> {
    const settings = await getSettings(store);
    const second = lang === secondLang(settings) ? lang : null;
    const siteName = (second && settings.translations[second]?.siteName) || settings.siteName;
    const t = createT(lang);
    if (m.audience.type === 'activity') {
      return memberMail(siteName, to, m.subject, `${m.text}\n\n-- \n${t('Vous recevez ce message parce que vous êtes inscrit à « {title} ».', { title: m.activityTitle ?? '' })}\n`);
    }
    const url = `${env.publicUrl}${prefixed(second ? `/${second}` : '', '/courriels/desabonnement')}?adresse=${encodeURIComponent(to)}&jeton=${await sign(to)}`;
    const reason = m.audience.type === 'subscribers' ? t('Vous recevez ce message parce que vous êtes abonné à l’infolettre de {site}.', { site: siteName }) : t('Vous recevez ce message parce que vous avez un compte sur {site}.', { site: siteName });
    return {
      ...memberMail(siteName, to, m.subject, `${m.text}\n\n-- \n${reason}\n${t('Ne plus recevoir ces messages : {url}', { url })}\n`),
      headers: { 'List-Unsubscribe': `<${url}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
    };
  }

  /** Désabonnement ou retrait survenu depuis la création de l'envoi. Les messages d'activité partent toujours. */
  async function withdrawn(type: MailingDoc['audience']['type'], email: string) {
    if (type === 'activity') return false;
    if (await optedOut(email)) return true;
    return type === 'subscribers' && !(await store.subscribers.findOne({ _id: email, status: 'active' }));
  }

  let failures = 0;
  /** Envoie au plus un message. Le curseur avance avant l'envoi : un redémarrage ne crée pas de doublon. */
  async function step() {
    const { send } = mailer;
    if (!send || !env.publicUrl) return;
    if (await priority?.()) return;
    // Sans le Pro, les envois en cours attendent sans être perdus.
    if (license && !license.has('mailings')) return;
    const [current] = await store.mailings.find({ status: 'sending' }).sort({ createdAt: 1 }).limit(1).toArray();
    if (!current) return;
    const { _id, next } = current;
    const claimed = await store.mailings.findOneAndUpdate({ _id, next, status: 'sending' }, { $set: { next: next + 1 } }, { returnDocument: 'after' });
    if (!claimed) return;
    const to = claimed.recipients[next];
    // Une personne peut se désabonner pendant l'envoi.
    if (to && !(await withdrawn(claimed.audience.type, to.email))) {
      try {
        await send(await compose(claimed, to.email, to.lang));
        failures = 0;
        await store.mailings.updateOne({ _id }, { $inc: { sent: 1 } });
      } catch (e) {
        log.warn(e, 'Courriel groupé non envoyé');
        await store.mailings.updateOne({ _id }, { $inc: { failed: 1 } });
        if (++failures >= MAX_FAILURES) {
          failures = 0;
          await store.mailings.updateOne({ _id, status: 'sending' }, { $set: { status: 'stopped' } });
        }
      }
    }
    if (next + 1 >= claimed.recipients.length) await store.mailings.updateOne({ _id }, { $set: { status: 'done' } });
  }

  let running: Promise<void> | null = null;
  const tick = () => (running ??= step().catch((e: unknown) => log.error(e, 'File d’envoi')).finally(() => (running = null)));

  let timer: NodeJS.Timeout | undefined;
  return {
    ready,
    recipients,
    compose,
    tick,
    signed,
    optedOut,
    setOptOut,
    start(interval: number) {
      if (interval) timer = setInterval(() => void tick(), interval).unref();
    },
    async stop() {
      clearInterval(timer);
      await running;
    },
  };
}
export type Mailings = ReturnType<typeof createMailings>;

export function registerMailings(app: FastifyInstance, store: Store, env: Env, mailings: Mailings, mailer: Mailer) {
  const admin = { config: { access: 'admin' as const } };
  const pro = { config: { access: 'admin' as const, feature: 'mailings' as const } };
  const assertReady = () => {
    if (!mailings.ready()) throw new HttpError(409, 'Il faut un serveur SMTP et l’adresse publique du site (« Réglages ») pour envoyer des courriels.');
  };
  async function activityTitle(audience: z.output<typeof zAudience>) {
    if (audience.type !== 'activity') return undefined;
    const found = await store.activities.findOne({ _id: audience.activityId });
    if (!found) throw notFound('Activité');
    return found.title;
  }

  app.get('/api/mailings', admin, async () => (await store.mailings.find().sort({ createdAt: -1 }).toArray()).map(view));
  app.post('/api/mailings/recipients', admin, async (req) => ({ count: (await mailings.recipients(zAudience.parse(req.body))).length }));

  app.get<{ Params: { id: string } }>('/api/mailings/article/:id', admin, async (req) => {
    const settings = await getSettings(store);
    const post = await store.posts.findOne({ ...onlinePosts(settings), _id: req.params.id });
    if (!post) throw notFound('Article');
    const link = env.publicUrl + prefixed(post.lang ? `/${post.lang}` : '', `/articles/${post.slug}`);
    return { subject: post.title, text: [post.excerpt, env.publicUrl ? link : ''].filter(Boolean).join('\n\n') };
  });

  app.post('/api/mailings/test', { config: { access: 'admin', feature: 'mailings', rateLimit: { max: 5, timeWindow: '1 minute' } } }, async (req) => {
    assertReady();
    const message = zMessage.parse(req.body);
    const audience = zAudience.parse((req.body as { audience?: unknown }).audience);
    const to = zEmail.parse(req.user!.email);
    const mail = await mailings.compose({ ...message, audience, activityTitle: await activityTitle(audience) }, to, headerLang(req));
    await mailer.send!(mail).catch((e: unknown) => {
      req.log.warn(e, 'Envoi du courriel d’essai impossible');
      throw new HttpError(502, 'Envoi impossible : {reason}', undefined, (t) => ({ reason: e instanceof Error ? e.message : t('erreur SMTP') }));
    });
    return { to };
  });

  app.post('/api/mailings', { ...pro, bodyLimit: 256 * 1024 }, async (req) => {
    assertReady();
    const message = zMessage.parse(req.body);
    const audience = zAudience.parse((req.body as { audience?: unknown }).audience);
    const title = await activityTitle(audience);
    const list = await mailings.recipients(audience);
    if (!list.length) throw new HttpError(409, 'Aucun destinataire');
    const doc: MailingDoc = { _id: newId(), ...message, audience, activityTitle: title, recipients: list, next: 0, sent: 0, failed: 0, status: 'sending', createdAt: new Date().toISOString(), by: req.user!.name };
    await store.mailings.insertOne(doc);
    return view(doc);
  });

  type ById = { Params: { id: string } };
  const change = async (id: string, from: MailingDoc['status'], to: MailingDoc['status']) => {
    const next = await store.mailings.findOneAndUpdate({ _id: id, status: from }, { $set: { status: to } }, { returnDocument: 'after' });
    if (!next) throw new HttpError(409, 'Cet envoi a changé d’état : rechargez la page');
    return view(next);
  };
  app.post<ById>('/api/mailings/:id/stop', admin, (req) => change(req.params.id, 'sending', 'stopped'));
  app.post<ById>('/api/mailings/:id/resume', pro, (req) => change(req.params.id, 'stopped', 'sending'));
  app.delete<ById>('/api/mailings/:id', admin, async (req) => {
    const found = await store.mailings.findOne({ _id: req.params.id });
    if (!found) throw notFound();
    if (found.status === 'sending') throw new HttpError(409, 'Arrêtez l’envoi avant de le supprimer');
    await store.mailings.deleteOne({ _id: found._id });
    return { ok: true };
  });
}
