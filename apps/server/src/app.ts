import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import cookie from '@fastify/cookie';
import formbody from '@fastify/formbody';
import multipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyServerOptions } from 'fastify';
import { ZodError } from 'zod';
import { createActivities, registerActivities } from './activities';
import { registerAttendanceReport } from './attendance-report';
import { createPolls, registerPolls } from './polls';
import { registerComments } from './comments';
import { registerSubscribers } from './subscribers';
import { createShop } from './shop/service';
import { registerShopAdmin } from './shop/admin';
import { createMailings, MAIL_INTERVAL, registerMailings } from './mailings';
import { registerAi } from './ai/routes';
import { registerAuth } from './auth/plugin';
import { createBackups, registerBackups, type Backups } from './backup';
import { createBackupAlert } from './backup-alert';
import { registerAuthRoutes } from './auth/routes';
import { createDataService } from './data/bindings';
import type { Store } from './store';
import type { Env } from './env';
import { HttpError } from './errors';
import { createImages } from './images';
import { createLicense, registerLicense, type License, type LicenseOptions } from './license';
import { createMailer, createMailService, registerMail, type SendMail } from './mail';
import { createPublicUrl, registerPublicUrl } from './public-url';
import { registerPublic } from './render/routes';
import { registerBrowser } from './routes/browser';
import { registerMedia } from './routes/media';
import { registerPages } from './routes/pages';
import { registerResources } from './routes/resources';
import { registerTransfer } from './transfer/routes';
import { registerTrash } from './trash';
import { registerRedirects } from './redirects';
import { registerStats } from './stats';
import { registerTranslations } from './translations';
import { removeUnusedThemes, upgradeData } from './upgrade';
import { githubRelease, registerUpdate, type FetchRelease } from './update';
import { prefixed, secondLang, translate, type Lang } from '@ologic/shared';
import { escapeHtml } from './sanitize';
import { registerCheck } from './check';
import { createGeocoder } from './geocode';
import { CALENDAR_INTERVAL, createGoogleCalendar, registerGoogleCalendar } from './google-calendar';
import { requestLang, stripLang, translateIssue } from './i18n';
import { getSettings } from './render/context';

const CSP = "default-src 'self'; img-src 'self' https: http: data: blob:; style-src 'self' 'unsafe-inline'; font-src 'self' data:; media-src 'self' https:; frame-src 'self' https://www.youtube-nocookie.com https://player.vimeo.com https://www.openstreetmap.org; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'";

const errorPage = (lang: Lang, message: string) =>
  `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>${escapeHtml(message)}</title><style>body{font-family:system-ui,sans-serif;max-width:32rem;margin:4rem auto;padding:0 1rem}</style></head><body><p role="alert">${escapeHtml(message)}</p><p><a href="/">${escapeHtml(translate(lang, 'Aller sur le site'))}</a></p></body></html>`;

export interface AppOptions { env: Env; publicDir: string; adminDir: string; logger?: FastifyServerOptions['logger']; announceSetup?: (token: string) => void; fetchRelease?: FetchRelease; sendMail?: SendMail | null; backups?: Backups; license?: LicenseOptions; /** Reçoit le service de licence, pour que le serveur lance l'annonce. */ onLicense?: (license: License) => void; /** Délai entre deux courriels groupés; 0 : file arrêtée. */ mailInterval?: number; /** Appels aux fournisseurs de paiement. */ shopFetch?: typeof fetch; /** Appels aux fournisseurs d'IA. */ aiFetch?: typeof fetch; /** Appels à Nominatim, pour la carte des activités. */ geoFetch?: typeof fetch }

export async function buildApp(store: Store, { env: fileEnv, publicDir, adminDir, logger = false, announceSetup = () => undefined, fetchRelease = githubRelease, sendMail = createMailer(fileEnv), backups = createBackups(store, fileEnv), mailInterval = MAIL_INTERVAL, license: licenseOptions, onLicense, shopFetch = fetch, aiFetch, geoFetch = fetch }: AppOptions) {
  // `env.publicUrl` suit l'adresse saisie dans « Réglages », sans redémarrage.
  const address = await createPublicUrl(store, fileEnv.publicUrl);
  const env: Env = { ...fileEnv };
  Object.defineProperty(env, 'publicUrl', { get: () => address.url });
  const app = Fastify({ logger, trustProxy: env.trustProxy, rewriteUrl: stripLang, routerOptions: { maxParamLength: 300 } });

  await app.register(cookie);
  await app.register(formbody);
  await app.register(multipart);
  await app.register(rateLimit, { global: false, errorResponseBuilder: (_req, c) => new HttpError(429, 'Trop de tentatives. Réessayez dans {after}.', undefined, { after: c.after }) });

  // Un préfixe de langue que le site n'offre pas renvoie vers l'adresse sans préfixe.
  app.addHook('onRequest', async (req, reply) => {
    if (!req.raw.olLang || req.raw.olLang === secondLang(await getSettings(store))) return;
    delete req.raw.olLang;
    return reply.redirect(req.url, req.method === 'GET' || req.method === 'HEAD' ? 302 : 307);
  });

  app.addHook('onSend', async (req, reply) => {
    // Les redirections restent dans la langue visitée.
    const to = reply.getHeader('location');
    if (req.raw.olLang && typeof to === 'string' && /^\/(?!\/)/.test(to) && !/^\/(fr|en|api|admin|assets)([/?#]|$)/.test(to)) reply.header('location', prefixed(`/${req.raw.olLang}`, to));
    reply.header('x-content-type-options', 'nosniff').header('referrer-policy', 'strict-origin-when-cross-origin').header('content-security-policy', CSP);
    if (req.url.startsWith('/api')) reply.header('cache-control', 'no-store');
  });

  app.setErrorHandler(async (err: Error & { statusCode?: number; code?: string | number; details?: unknown }, req, reply) => {
    // La lecture des réglages ne doit pas remplacer l'erreur d'origine par une autre.
    const lang = await requestLang(store, req).catch(() => 'fr' as const);
    if (err instanceof ZodError) {
      const issues = err.issues.map((i) => ({ path: i.path.join('.'), message: translateIssue(lang, i.message, i.path.join('.')) }));
      return reply.code(400).send({ error: issues.map((i) => i.message).filter((m, n, a) => a.indexOf(m) === n).slice(0, 3).join(' · '), issues });
    }
    if (err.code === 11000) return reply.code(409).send({ error: translate(lang, 'Cet identifiant ou cette adresse est déjà utilisé') });
    const status = err.statusCode ?? 500;
    if (status >= 500) req.log.error(err);
    // Un navigateur qui ouvre une page publique reçoit une page, pas du JSON.
    const page = !req.url.startsWith('/api') && req.headers.accept?.includes('text/html');
    const send = (body: { error: string; details?: unknown }) =>
      page ? reply.code(status).type('text/html; charset=utf-8').header('cache-control', 'no-store').send(errorPage(lang, body.error)) : reply.code(status).send(body);
    if (status >= 500 && !(err instanceof HttpError)) return send({ error: translate(lang, 'Erreur interne du serveur. Consultez le journal du serveur.') });
    if (err instanceof HttpError) return send({ error: err.localized(lang), details: err.details });
    // Les messages de Fastify et de ses modules sont en anglais : un visiteur n'a pas à les lire.
    return send({ error: page ? translate(lang, 'La demande n’a pas pu être traitée.') : err.message, details: err.details });
  });

  await upgradeData(store);
  await removeUnusedThemes(store);
  if (await store.pages.findOne({ kind: 'page', slug: { $in: ['fr', 'en'] } }, { projection: { _id: 1 } })) app.log.warn('Une page porte l’adresse « fr » ou « en », réservée aux langues : changez son adresse.');
  registerAuth(app, store, env);
  const license = await createLicense(store, env, app.log, licenseOptions);
  registerLicense(app, license);
  onLicense?.(license);
  app.addHook('onClose', () => license.stop());
  const mailer = await createMailService(store, sendMail);
  const data = createDataService(store, env.allowedPrivateHosts, (message) => app.log.warn(message));
  const { authenticate, sendAdminReset } = await registerAuthRoutes(app, store, announceSetup, mailer, env, license);
  // Le bloc « Infolettre » ne paraît que si un abonnement peut aboutir.
  registerPages(app, store, data, () => Boolean(mailer.send && env.publicUrl) && license.has('mailings'));
  const activities = createActivities(store, env, mailer, app.log, license);
  registerResources(app, store, data, activities, license);
  registerActivities(app, store, activities);
  registerAttendanceReport(app, store);
  const polls = createPolls(store);
  registerPolls(app, store, polls);
  registerSubscribers(app, store);
  registerComments(app, store);
  const calendar = createGoogleCalendar(store, env, activities, app.log, license);
  registerGoogleCalendar(app, calendar);
  calendar.start(CALENDAR_INTERVAL);
  app.addHook('onClose', () => calendar.stop());
  registerTranslations(app, store);
  const shop = createShop(store, env, mailer, app.log, license, shopFetch);
  registerShopAdmin(app, store, env, shop);
  shop.start();
  app.addHook('onClose', () => shop.stop());
  const images = createImages(store);
  // Les pages qui citent un fichier remplacé en demandent la nouvelle version.
  app.addHook('onSend', async (_req, reply, payload) =>
    typeof payload === 'string' && String(reply.getHeader('content-type')).startsWith('text/html') ? images.versioned(payload) : payload);
  registerMedia(app, store, images, backups);
  registerBrowser(app, store);
  await registerTrash(app, store);
  registerRedirects(app, store);
  registerCheck(app, store);
  registerTransfer(app, store);
  registerUpdate(app, fetchRelease);
  registerMail(app, mailer, env);
  registerPublicUrl(app, address);
  registerBackups(app, backups);
  backups.onCheck(createBackupAlert(store, env, mailer, app.log));
  const mailings = createMailings(store, env, mailer, app.log, () => activities.remind(), license);
  registerMailings(app, store, env, mailings, mailer);
  mailings.start(mailInterval);
  app.addHook('onClose', () => mailings.stop());
  registerAi(app, store, env, aiFetch);
  app.all('/api/*', { config: { access: 'public' } }, async () => {
    throw new HttpError(404, "Cette adresse d'API n'existe pas");
  });

  await app.register(fastifyStatic, { root: publicDir, prefix: '/assets/', maxAge: '1h' });
  if (existsSync(resolve(adminDir, 'index.html'))) {
    await app.register(fastifyStatic, { root: resolve(adminDir, 'assets'), prefix: '/admin/assets/', decorateReply: false, immutable: true, maxAge: '1y' });
    const index = async (_: unknown, reply: import('fastify').FastifyReply) => reply.header('cache-control', 'no-cache').sendFile('index.html', adminDir);
    app.get('/admin', index);
    app.get('/admin/*', index);
  }
  registerPublic(app, store, data, env, mailer, images, authenticate, sendAdminReset, registerStats(app, store, env), activities, mailings, polls, license, shop, createGeocoder(store, env, geoFetch, app.log));
  return app;
}
