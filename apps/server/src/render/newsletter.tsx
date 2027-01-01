// Abonnement à l'infolettre : demande, puis confirmation par le lien envoyé à l'adresse.
import { createHash, randomBytes } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { createT, prefixed, zEmail } from '@ologic/shared';
import type { SendView } from '../auth/members';
import { checkCaptcha, newChallenge } from '../captcha';
import type { Env } from '../env';
import { createLock, HttpError, notFound } from '../errors';
import { pageLang } from '../i18n';
import { memberMail, type Mailer } from '../mail';
import type { Mailings } from '../mailings';
import type { Store, SubscriberDoc } from '../store';
import { getSettings } from './context';

const PATH = '/courriels/abonnement';
const CONFIRM = '/courriels/confirmation';
const FORM_ID = 'newsletter';
export const CONFIRM_HOURS = 48;
/** Pas de second courriel à la même adresse avant ce délai : le formulaire ne peut pas servir à l'inonder. */
const RESEND_MS = 15 * 60_000;
/** Au-delà, le formulaire public ne peut plus remplir le stockage. */
const MAX_PENDING = 1000;
const digest = (token: string) => createHash('sha256').update(token).digest('hex');

interface Options { store: Store; env: Env; mailer: Mailer; mailings: Mailings; view: SendView; canSubscribe: () => boolean }

export function registerNewsletter(app: FastifyInstance, { store, env, mailer, mailings, view, canSubscribe }: Options) {
  const limit = (max: number) => ({ config: { rateLimit: { max, timeWindow: '1 minute' } }, bodyLimit: 16 * 1024 });
  const lock = createLock();
  const assertOpen = () => {
    if (!canSubscribe()) throw notFound('Page');
  };
  const expired = () => new Date(Date.now() - CONFIRM_HOURS * 3600_000).toISOString();

  /** Rend le jeton à envoyer, ou null s'il n'y a rien à faire. */
  const request = (email: string, lang: SubscriberDoc['lang']) =>
    lock(async () => {
      await store.subscribers.deleteMany({ status: 'pending', sentAt: { $lt: expired() } });
      const found = await store.subscribers.findOne({ _id: email });
      if (found?.status === 'active' && !(await mailings.optedOut(email))) return null;
      if (found?.token && Date.parse(found.sentAt) > Date.now() - RESEND_MS) return null;
      if (!found && (await store.subscribers.countDocuments({ status: 'pending' })) >= MAX_PENDING) throw new HttpError(429, 'Trop d’abonnements attendent une confirmation. Réessayez plus tard.');
      const token = randomBytes(32).toString('base64url');
      const now = new Date().toISOString();
      await store.subscribers.replaceOne({ _id: email }, { ...(found ?? { _id: email, status: 'pending', createdAt: now }), lang, token: digest(token), sentAt: now }, { upsert: true });
      return token;
    });

  app.get(`${PATH}/captcha`, limit(30), async (_req, reply) => {
    assertOpen();
    reply.header('cache-control', 'no-store');
    return newChallenge(store, FORM_ID);
  });

  app.post(PATH, limit(5), async (req, reply) => {
    assertOpen();
    const lang = await pageLang(store, req);
    const t = createT(lang);
    const body = (req.body ?? {}) as Record<string, unknown>;
    // La même réponse que l'adresse soit nouvelle ou déjà abonnée.
    const done = () => ({ message: t('Consultez vos courriels pour confirmer votre abonnement.') });
    const refuse = (message: string) => reply.code(400).send({ error: message });
    // Champ piège rempli : on répond comme si tout allait bien, sans rien enregistrer.
    if (body._site_web) return done();
    const email = zEmail.safeParse(body.email);
    if (!email.success) return refuse(t('Adresse courriel invalide'));
    if (!(await checkCaptcha(store, FORM_ID, body._captcha))) return refuse(t('La vérification anti-robot a échoué. Réessayez.'));
    const token = await request(email.data, lang);
    if (token) {
      const settings = await getSettings(store);
      const second = req.raw.olLang ? settings.translations[req.raw.olLang]?.siteName : '';
      const siteName = second || settings.siteName;
      const url = `${env.publicUrl}${prefixed(req.raw.olLang ? `/${req.raw.olLang}` : '', CONFIRM)}?adresse=${encodeURIComponent(email.data)}&jeton=${token}`;
      const text = `${t('Pour recevoir l’infolettre de {site}, confirmez votre abonnement :', { site: siteName })}\n${url}\n\n${t('Ce lien est valable {n} heures. Si vous n\'avez rien demandé, ignorez ce message.', { n: CONFIRM_HOURS })}\n`;
      // Sans attendre : la durée de la réponse ne dit pas si un message part.
      void mailer.send!(memberMail(siteName, email.data, t('Confirmez votre abonnement'), text)).catch((e: unknown) => req.log.warn(e, 'Courriel de confirmation non envoyé'));
    }
    return done();
  });

  type Link = { Querystring: { adresse?: unknown; jeton?: unknown } };
  async function read(req: FastifyRequest<Link>) {
    const { adresse, jeton } = req.query;
    if (typeof adresse !== 'string' || typeof jeton !== 'string') return null;
    const found = await store.subscribers.findOne({ _id: adresse, token: digest(jeton), sentAt: { $gte: expired() } });
    return found ? { email: adresse, token: jeton } : null;
  }
  const invalid = async (req: FastifyRequest, reply: FastifyReply) => {
    reply.code(410);
    const t = createT(await pageLang(store, req));
    return view(req, reply, t('Lien expiré'), <p>{t('Ce lien de confirmation n’est plus valable. Abonnez-vous de nouveau.')}</p>);
  };

  // La page demande un clic : les logiciels de courriel visitent les liens d'eux-mêmes.
  app.get<Link>(CONFIRM, async (req, reply) => {
    reply.header('referrer-policy', 'no-referrer');
    const link = await read(req);
    if (!link) return invalid(req, reply);
    const t = createT(await pageLang(store, req));
    const action = `${req.raw.olLang ? `/${req.raw.olLang}` : ''}${CONFIRM}?adresse=${encodeURIComponent(link.email)}&jeton=${link.token}`;
    return view(req, reply, t('Confirmez votre abonnement'), (
      <form className="ol-member" method="post" action={action}>
        <p>{t('Envoyer l’infolettre à {email}?', { email: link.email })}</p>
        <button type="submit" className="ol-button ol-button-solid">{t('Confirmer')}</button>
      </form>
    ));
  });

  app.post<Link>(CONFIRM, limit(10), async (req, reply) => {
    const link = await read(req);
    if (!link) return invalid(req, reply);
    await store.subscribers.updateOne({ _id: link.email }, { $set: { status: 'active', confirmedAt: new Date().toISOString(), token: '' } });
    // Confirmer annule un désabonnement antérieur.
    await mailings.setOptOut(link.email, false);
    const t = createT(await pageLang(store, req));
    return view(req, reply, t('Abonnement confirmé'), <p>{t('Vous recevrez désormais l’infolettre.')}</p>);
  });
}
