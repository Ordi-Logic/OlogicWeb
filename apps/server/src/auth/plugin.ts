import '@fastify/cookie';
import '@fastify/rate-limit';
import { createHash, randomBytes } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { hasRole, isStaff, ROLE_LABELS, type PublicUser, type Role } from '@ologic/shared';
import type { Store, UserDoc } from '../store';
import type { Env } from '../env';
import { HttpError } from '../errors';

export type Access = 'public' | 'staff' | Role | readonly Role[];

declare module 'fastify' {
  /** Un rôle, plusieurs (l'un suffit), `staff` (tout compte d'administration) ou `public`. */
  interface FastifyContextConfig { access?: Access }
  interface FastifyRequest { user: UserDoc | null; sessionId: string | null }
}

const COOKIE = 'ologic_session';
const DAYS = 7;
const digest = (token: string) => createHash('sha256').update(token).digest('hex');

export const publicUser = ({ _id, name, email, phone, roles, createdAt, lastLoginAt, totp, status, language, invite }: UserDoc): PublicUser => ({ _id, name, email, ...(phone && { phone }), roles, createdAt, lastLoginAt, totp: Boolean(totp), status: status ?? 'active', ...(invite && { invited: true }), ...(language && { language }) });

/** Personne connectée d'après le témoin de session; renseigne aussi `req.user`. */
export async function sessionUser(store: Store, req: FastifyRequest): Promise<UserDoc | null> {
  const token = req.cookies[COOKIE];
  if (!token) return null;
  const session = await store.sessions.findOne({ _id: digest(token), expiresAt: { $gt: new Date() } });
  if (!session) return null;
  req.user = await store.users.findOne({ _id: session.userId });
  req.sessionId = session._id;
  return req.user;
}

export function registerAuth(app: FastifyInstance, store: Store, env: Env) {
  app.decorateRequest('user', null);
  app.decorateRequest('sessionId', null);

  // Une route d'API sans niveau d'accès déclaré empêche le démarrage.
  app.addHook('onRoute', (route) => {
    if (route.url.startsWith('/api') && !route.config?.access) throw new Error(`Niveau d'accès manquant : ${String(route.method)} ${route.url}`);
  });

  app.addHook('onRequest', async (req) => {
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) checkOrigin(req, env);
    const access = req.routeOptions.config.access;
    if (!req.url.startsWith('/api')) return;
    await sessionUser(store, req);
    if (access === undefined || access === 'public') return;
    if (!req.user) throw new HttpError(401, 'Connexion requise');
    if (access === 'staff') {
      if (!isStaff(req.user.roles)) throw new HttpError(403, 'Cette action est réservée à l’administration');
      return;
    }
    if (!hasRole(req.user.roles, access)) {
      // Plusieurs rôles possibles : on nomme le gestionnaire, pas la simple consultation.
      const needed = typeof access === 'string' ? access : (access.find((r) => r !== 'lecture') ?? access[0]!);
      throw new HttpError(403, 'Cette action demande le rôle « {role} »', undefined, (t) => ({ role: t(ROLE_LABELS[needed]) }));
    }
  });
}

/** Protection CSRF : un navigateur envoie toujours Origin avec une requête d'écriture. */
function checkOrigin(req: FastifyRequest, env: Env) {
  const origin = req.headers.origin;
  if (!origin) return;
  let host: string;
  try {
    host = new URL(origin).host;
  } catch {
    throw new HttpError(403, 'Origine refusée');
  }
  if (host !== req.host && origin !== env.publicUrl) throw new HttpError(403, 'Origine refusée');
}

export async function openSession(store: Store, reply: FastifyReply, userId: string) {
  const token = randomBytes(32).toString('base64url');
  await store.sessions.insertOne({ _id: digest(token), userId, expiresAt: new Date(Date.now() + DAYS * 864e5) });
  reply.setCookie(COOKIE, token, { path: '/', httpOnly: true, sameSite: 'lax', secure: reply.request.protocol === 'https', maxAge: DAYS * 86400 });
}

export async function closeSession(store: Store, req: FastifyRequest, reply: FastifyReply) {
  if (req.sessionId) await store.sessions.deleteOne({ _id: req.sessionId });
  reply.clearCookie(COOKIE, { path: '/' });
}
