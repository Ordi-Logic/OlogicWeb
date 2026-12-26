import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import cookie from '@fastify/cookie';
import formbody from '@fastify/formbody';
import multipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyServerOptions } from 'fastify';
import { ZodError } from 'zod';
import { registerAuth } from './auth/plugin';
import { createBackups, registerBackups, type Backups } from './backup';
import { registerAuthRoutes } from './auth/routes';
import { createDataService } from './data/bindings';
import type { Store } from './store';
import type { Env } from './env';
import { HttpError } from './errors';
import { createImages } from './images';
import { createMailer, createMailService, registerMail, type SendMail } from './mail';
import { registerPublic } from './render/routes';
import { registerBrowser } from './routes/browser';
import { registerMedia } from './routes/media';
import { registerPages } from './routes/pages';
import { registerResources } from './routes/resources';
import { registerTransfer } from './transfer/routes';
import { registerTrash } from './trash';
import { upgradeData } from './upgrade';
import { githubRelease, registerUpdate, type FetchRelease } from './update';

const CSP = "default-src 'self'; img-src 'self' https: http: data: blob:; style-src 'self' 'unsafe-inline'; font-src 'self' data:; media-src 'self' https:; frame-src 'self' https://www.youtube-nocookie.com https://player.vimeo.com https://www.openstreetmap.org; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'";

export interface AppOptions { env: Env; publicDir: string; adminDir: string; logger?: FastifyServerOptions['logger']; announceSetup?: (token: string) => void; fetchRelease?: FetchRelease; sendMail?: SendMail | null; backups?: Backups }

export async function buildApp(store: Store, { env, publicDir, adminDir, logger = false, announceSetup = () => undefined, fetchRelease = githubRelease, sendMail = createMailer(env), backups = createBackups(store, env) }: AppOptions) {
  const app = Fastify({ logger, trustProxy: env.trustProxy, routerOptions: { maxParamLength: 300 } });

  await app.register(cookie);
  await app.register(formbody);
  await app.register(multipart);
  await app.register(rateLimit, { global: false, errorResponseBuilder: (_req, c) => new HttpError(429, `Trop de tentatives. Réessayez dans ${c.after}.`) });

  app.addHook('onSend', async (req, reply) => {
    reply.header('x-content-type-options', 'nosniff').header('referrer-policy', 'strict-origin-when-cross-origin').header('content-security-policy', CSP);
    if (req.url.startsWith('/api')) reply.header('cache-control', 'no-store');
  });

  app.setErrorHandler((err: Error & { statusCode?: number; code?: string | number; details?: unknown }, req, reply) => {
    if (err instanceof ZodError) {
      const issues = err.issues.map((i) => ({ path: i.path.join('.'), message: i.message }));
      return reply.code(400).send({ error: issues.map((i) => i.message).filter((m, n, a) => a.indexOf(m) === n).slice(0, 3).join(' · '), issues });
    }
    if (err.code === 11000) return reply.code(409).send({ error: 'Cet identifiant ou cette adresse est déjà utilisé' });
    const status = err.statusCode ?? 500;
    if (status >= 500 && !(err instanceof HttpError)) {
      req.log.error(err);
      return reply.code(status).send({ error: 'Erreur interne du serveur. Consultez le journal du serveur.' });
    }
    return reply.code(status).send({ error: err.message, details: err.details });
  });

  await upgradeData(store);
  registerAuth(app, store, env);
  const mailer = await createMailService(store, sendMail);
  const data = createDataService(store, env.allowedPrivateHosts);
  const { authenticate } = await registerAuthRoutes(app, store, announceSetup, mailer, env.publicUrl);
  registerPages(app, store, data);
  registerResources(app, store, data);
  const images = createImages(store);
  registerMedia(app, store, images);
  registerBrowser(app, store);
  await registerTrash(app, store);
  registerTransfer(app, store);
  registerUpdate(app, fetchRelease);
  registerMail(app, mailer, env.publicUrl);
  registerBackups(app, backups);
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
  registerPublic(app, store, data, env, mailer, images, authenticate);
  return app;
}
