import { randomBytes, timingSafeEqual } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { newId, zEmail, zPassword, zRole } from '@ologic/shared';
import type { Store, UserDoc } from '../store';
import { createLock, HttpError, notFound } from '../errors';
import { seedSite } from '../seed';
import { closeSession, openSession, publicUser } from './plugin';
import { hashPassword, verifyPassword } from './passwords';

const zUserName = z.string().trim().min(1, 'Nom requis').max(200);
const limit = { rateLimit: { max: 10, timeWindow: '1 minute' } };

export async function registerAuthRoutes(app: FastifyInstance, store: Store, announce: (token: string) => void) {
  const lock = createLock();
  let setupToken: string | null = null;
  if ((await store.users.countDocuments({}, { limit: 1 })) === 0) {
    setupToken = randomBytes(12).toString('hex');
    announce(setupToken);
  }
  const dummyHash = await hashPassword(randomBytes(16).toString('hex'));

  const createUser = async (u: { name: string; email: string; password: string; role: UserDoc['role'] }) => {
    const user: UserDoc = { _id: newId(), name: u.name, email: u.email, role: u.role, passwordHash: await hashPassword(u.password), createdAt: new Date().toISOString(), lastLoginAt: null };
    if (await store.users.findOne({ email: u.email })) throw new HttpError(409, 'Cette adresse courriel est déjà utilisée');
    await store.users.insertOne(user);
    return user;
  };

  app.get('/api/setup', { config: { access: 'public' } }, async () => ({ needed: setupToken !== null }));

  app.post('/api/setup', { config: { access: 'public', ...limit } }, async (req, reply) => {
    const body = z.object({ token: z.string().max(200), siteName: z.string().trim().min(1, 'Nom du site requis').max(200), name: zUserName, email: zEmail, password: zPassword }).parse(req.body);
    return lock(async () => {
      if (!setupToken) throw new HttpError(403, "L'installation est déjà terminée");
      const a = Buffer.from(body.token.trim());
      const b = Buffer.from(setupToken);
      if (a.length !== b.length || !timingSafeEqual(a, b)) throw new HttpError(403, "Jeton d'installation invalide. Il est affiché dans la console du serveur.");
      await seedSite(store, body.siteName);
      const user = await createUser({ ...body, role: 'admin' });
      setupToken = null;
      await openSession(store, reply, user._id);
      return publicUser(user);
    });
  });

  app.post('/api/auth/login', { config: { access: 'public', ...limit } }, async (req, reply) => {
    const { email, password } = z.object({ email: z.string().trim().toLowerCase().max(200), password: z.string().max(200) }).parse(req.body);
    const user = await store.users.findOne({ email });
    // Le calcul a lieu même pour un compte inexistant, pour ne pas révéler les adresses connues.
    const ok = await verifyPassword(password, user?.passwordHash ?? dummyHash);
    if (!user || !ok) throw new HttpError(401, 'Courriel ou mot de passe incorrect');
    await store.users.updateOne({ _id: user._id }, { $set: { lastLoginAt: new Date().toISOString() } });
    await openSession(store, reply, user._id);
    return publicUser(user);
  });

  app.post('/api/auth/logout', { config: { access: 'public' } }, async (req, reply) => {
    await closeSession(store, req, reply);
    return { ok: true };
  });

  app.get('/api/auth/me', { config: { access: 'public' } }, async (req) => ({ user: req.user && publicUser(req.user) }));

  app.post('/api/auth/password', { config: { access: 'lecture', ...limit } }, async (req) => {
    const { current, password } = z.object({ current: z.string().max(200), password: zPassword }).parse(req.body);
    const user = req.user!;
    if (!(await verifyPassword(current, user.passwordHash))) throw new HttpError(400, 'Le mot de passe actuel est incorrect');
    await store.users.updateOne({ _id: user._id }, { $set: { passwordHash: await hashPassword(password) } });
    await store.sessions.deleteMany({ userId: user._id, _id: { $ne: req.sessionId! } });
    return { ok: true };
  });

  /* ---------- Gestion des utilisateurs ---------- */
  const admin = { config: { access: 'admin' as const } };
  const assertAnotherAdmin = async (id: string) => {
    if (!(await store.users.findOne({ role: 'admin', _id: { $ne: id } }))) throw new HttpError(409, 'Il doit rester au moins un administrateur');
  };

  app.get('/api/users', admin, async () => (await store.users.find().sort({ name: 1 }).toArray()).map(publicUser));

  app.post('/api/users', admin, async (req) => {
    const body = z.object({ name: zUserName, email: zEmail, password: zPassword, role: zRole }).parse(req.body);
    return publicUser(await lock(() => createUser(body)));
  });

  app.put<{ Params: { id: string } }>('/api/users/:id', admin, async (req) => {
    const { id } = req.params;
    const body = z.object({ name: zUserName, email: zEmail, role: zRole, password: z.union([zPassword, z.literal('')]).default('') }).parse(req.body);
    return lock(async () => {
      const user = await store.users.findOne({ _id: id });
      if (!user) throw notFound('Utilisateur');
      if (body.role !== 'admin') await assertAnotherAdmin(id);
      if (await store.users.findOne({ email: body.email, _id: { $ne: id } })) throw new HttpError(409, 'Cette adresse courriel est déjà utilisée');
      const next: UserDoc = { ...user, name: body.name, email: body.email, role: body.role, passwordHash: body.password ? await hashPassword(body.password) : user.passwordHash };
      await store.users.replaceOne({ _id: id }, next);
      if (body.password) await store.sessions.deleteMany({ userId: id, _id: { $ne: req.sessionId! } });
      return publicUser(next);
    });
  });

  app.delete<{ Params: { id: string } }>('/api/users/:id', admin, async (req) =>
    lock(async () => {
      const { id } = req.params;
      if (id === req.user!._id) throw new HttpError(409, 'Vous ne pouvez pas supprimer votre propre compte');
      await assertAnotherAdmin(id);
      if (!(await store.users.deleteOne({ _id: id })).deletedCount) throw notFound('Utilisateur');
      await store.sessions.deleteMany({ userId: id });
      return { ok: true };
    }),
  );
}
