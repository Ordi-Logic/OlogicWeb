import type { Env } from '../env';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { proRequired, type License } from '../license';
import type { FastifyBaseLogger, FastifyInstance } from 'fastify';
import { z } from 'zod';
import { createT, isStaff, LANGS, msg, newId, zEmail, zPassword, zPhone, zRoles } from '@ologic/shared';
import type { Store, UserDoc } from '../store';
import { createLock, HttpError, notFound } from '../errors';
import { memberMail, type Mailer } from '../mail';
import { seedSite } from '../seed';
import { getSettings } from '../render/context';
import { siteLang } from '../i18n';
import { closeSession, openSession, publicUser } from './plugin';
import { hashPassword, verifyPassword } from './passwords';
import { currentStep, hashRecovery, newRecoveryCodes, newSecret, otpauthUri, verifyTotp } from './totp';
import { forgetAiUser } from '../ai/configs';

/**
 * Courriel, mot de passe et second facteur d'un compte actif; partagé entre l'administration et le site.
 * `choose` : le mot de passe était temporaire. Aucune session ne doit alors être ouverte, et ce chemin mène au choix du mot de passe.
 */
export type Authenticate = (email: string, password: string, code: string, from: 'admin' | 'site') => Promise<{ user: UserDoc; choose?: undefined } | { user?: undefined; choose: string }>;

const zUserName = z.string().trim().min(1, 'Nom requis').max(200);
const limit = { rateLimit: { max: 10, timeWindow: '1 minute' } };
/** Durée d'un lien de réinitialisation d'un compte d'administration. */
const RESET_MINUTES = 60;
/** Durée d'un mot de passe temporaire et d'un lien d'activation. */
const INVITE_DAYS = 7;
/** Temps laissé pour choisir un mot de passe après une connexion avec le temporaire. */
const CHOOSE_MINUTES = 30;
const newToken = (minutes: number) => {
  const token = randomBytes(32).toString('base64url');
  return { token, stored: { hash: digest(token), expiresAt: new Date(Date.now() + minutes * 60_000).toISOString() } };
};
export const SAME_PASSWORD = msg('Choisissez un mot de passe différent du mot de passe temporaire');
const digest = (token: string) => createHash('sha256').update(token).digest('hex');

export async function registerAuthRoutes(app: FastifyInstance, store: Store, announce: (token: string) => void, mailer: Mailer, env: Pick<Env, 'publicUrl'>, license: Pick<License, 'has' | 'setTelemetry'>) {
  /** Sans le Pro, les comptes membres existants restent, mais aucun ne s'ajoute. */
  const assertMembers = () => {
    if (!license.has('members')) throw proRequired();
  };
  const lock = createLock();
  let setupToken: string | null = null;
  if ((await store.users.countDocuments({}, { limit: 1 })) === 0) {
    setupToken = randomBytes(12).toString('hex');
    announce(setupToken);
  }
  const dummyHash = await hashPassword(randomBytes(16).toString('hex'));

  const createUser = async (u: { name: string; email: string; password: string; roles: UserDoc['roles']; phone?: string }) => {
    const user: UserDoc = { _id: newId(), name: u.name, email: u.email, ...(u.phone && { phone: u.phone }), roles: u.roles, passwordHash: await hashPassword(u.password), createdAt: new Date().toISOString(), lastLoginAt: null };
    if (await store.users.findOne({ email: u.email })) throw new HttpError(409, 'Cette adresse courriel est déjà utilisée');
    await store.users.insertOne(user);
    return user;
  };

  app.get('/api/setup', { config: { access: 'public' } }, async () => ({ needed: setupToken !== null }));

  app.post('/api/setup', { config: { access: 'public', ...limit } }, async (req, reply) => {
    const body = z.object({ token: z.string().max(200), siteName: z.string().trim().min(1, 'Nom du site requis').max(200), name: zUserName, email: zEmail, password: zPassword, telemetry: z.boolean().default(true) }).parse(req.body);
    return lock(async () => {
      if (!setupToken) throw new HttpError(403, "L'installation est déjà terminée");
      const a = Buffer.from(body.token.trim());
      const b = Buffer.from(setupToken);
      if (a.length !== b.length || !timingSafeEqual(a, b)) throw new HttpError(403, "Jeton d'installation invalide. Il est affiché dans la console du serveur.");
      await license.setTelemetry(body.telemetry);
      await seedSite(store, body.siteName);
      const user = await createUser({ ...body, roles: ['admin'] });
      setupToken = null;
      await openSession(store, reply, user._id);
      return publicUser(user);
    });
  });

  /** Accepte le code de l'application ou un code de secours, et le rend inutilisable ensuite. */
  const consumeCode = (userId: string, code: string) =>
    lock(async () => {
      const totp = (await store.users.findOne({ _id: userId }))?.totp;
      if (!totp) return false;
      const step = verifyTotp(totp.secret, code.replace(/\s/g, ''), totp.lastStep);
      const hash = hashRecovery(code);
      if (step === null && !totp.recovery.includes(hash)) return false;
      const next = step === null ? { ...totp, recovery: totp.recovery.filter((h) => h !== hash) } : { ...totp, lastStep: step };
      // Le filtre refuse l'écriture si une autre instance a consommé un code entre-temps.
      return Boolean(await store.users.findOneAndUpdate({ _id: userId, 'totp.lastStep': totp.lastStep, 'totp.recovery': totp.recovery }, { $set: { totp: next } }, { returnDocument: 'after' }));
    });

  const authenticate: Authenticate = async (email, password, code, from) => {
    const user = await store.users.findOne({ email });
    // Le calcul a lieu même pour un compte inexistant, pour ne pas révéler les adresses connues.
    const ok = await verifyPassword(password, user?.passwordHash ?? dummyHash);
    if (!user || !ok || user.status === 'unconfirmed') throw new HttpError(401, 'Courriel ou mot de passe incorrect');
    if (user.status === 'pending') throw new HttpError(403, "Votre compte attend l'approbation d'un administrateur");
    // Le second facteur n'est demandé qu'après un mot de passe juste.
    if (user.totp) {
      if (!code.trim()) throw new HttpError(401, 'Entrez le code de vérification', { totp: true });
      if (!(await consumeCode(user._id, code))) throw new HttpError(401, 'Code de vérification incorrect ou déjà utilisé', { totp: true });
    }
    if (user.invite) {
      if (user.invite.expiresAt <= new Date().toISOString()) throw new HttpError(403, 'Ce mot de passe temporaire a expiré. Utilisez « Mot de passe oublié » ou demandez une nouvelle invitation à un administrateur.');
      const { token, stored } = newToken(CHOOSE_MINUTES);
      const admin = from === 'admin' && isStaff(user.roles);
      await store.users.updateOne({ _id: user._id }, { $set: admin ? { adminReset: stored } : { token: stored } });
      return { choose: admin ? `/admin/reinitialiser#${token}` : `/espace-membre/confirmer?jeton=${token}` };
    }
    await store.users.updateOne({ _id: user._id }, { $set: { lastLoginAt: new Date().toISOString() } });
    return { user };
  };

  app.post('/api/auth/login', { config: { access: 'public', ...limit } }, async (req, reply) => {
    const { email, password, code } = z.object({ email: z.string().trim().toLowerCase().max(200), password: z.string().max(200), code: z.string().max(40).default('') }).parse(req.body);
    const { user, choose } = await authenticate(email, password, code, 'admin');
    if (!user) return { choose };
    await openSession(store, reply, user._id);
    return publicUser(user);
  });

  app.post('/api/auth/logout', { config: { access: 'public' } }, async (req, reply) => {
    await closeSession(store, req, reply);
    return { ok: true };
  });

  app.get('/api/auth/me', { config: { access: 'public' } }, async (req) => ({ user: req.user && publicUser(req.user) }));

  /* ---------- Mot de passe oublié (administration) ---------- */
  const canReset = () => Boolean(mailer.send && env.publicUrl);
  const byReset = (token: string) => store.users.findOne({ 'adminReset.hash': digest(token), 'adminReset.expiresAt': { $gt: new Date().toISOString() } });

  app.get('/api/auth/forgot', { config: { access: 'public' } }, async () => ({ available: canReset() }));

  /** Lien de réinitialisation d'un compte d'administration, demandé ici ou sur la page du site. */
  const sendAdminReset = async (user: UserDoc, log: FastifyBaseLogger) => {
    const { token, stored } = newToken(RESET_MINUTES);
    await store.users.updateOne({ _id: user._id }, { $set: { adminReset: stored } });
    // Sans attendre : la durée de la réponse ne doit pas révéler si l'adresse est connue.
    void Promise.all([getSettings(store), siteLang(store)])
      .then(([{ siteName }, site]) => {
        const t = createT(user.language ?? site);
        // Le jeton est après « # » : il n'est envoyé ni au serveur ni dans ses journaux à l'ouverture.
        return mailer.send?.(memberMail(siteName, user.email, t('Nouveau mot de passe'), `${t('Pour choisir un nouveau mot de passe :')}\n${env.publicUrl}/admin/reinitialiser#${token}\n\n${t("Ce lien est valable {n} minutes et ne sert qu'une fois. Si vous n'avez rien demandé, ignorez ce message.", { n: RESET_MINUTES })}\n`));
      })
      .catch((e: unknown) => log.warn(e, 'Courriel de compte non envoyé'));
  };

  app.post('/api/auth/forgot', { config: { access: 'public', rateLimit: { max: 5, timeWindow: '1 minute' } } }, async (req) => {
    const { email } = z.object({ email: z.string().trim().toLowerCase().max(200) }).parse(req.body);
    if (!canReset()) throw new HttpError(409, "L'envoi de courriels n'est pas configuré");
    const user = await store.users.findOne({ email });
    // Même réponse dans tous les cas : elle ne révèle pas les adresses connues.
    if (user && isStaff(user.roles)) await sendAdminReset(user, req.log);
    return { ok: true };
  });

  /** La double authentification n'est pas touchée : le courriel seul ne suffit pas à entrer dans un compte protégé. */
  app.post('/api/auth/reset', { config: { access: 'public', ...limit } }, async (req) => {
    const { token, password } = z.object({ token: z.string().max(100), password: zPassword }).parse(req.body);
    const expired = () => new HttpError(410, "Ce lien n'est plus valable. Demandez-en un autre.");
    const known = await byReset(token);
    if (!known) throw expired();
    if (known.invite && (await verifyPassword(password, known.passwordHash))) throw new HttpError(400, SAME_PASSWORD);
    const passwordHash = await hashPassword(password);
    await lock(async () => {
      const user = await byReset(token);
      if (!user || !isStaff(user.roles)) throw expired();
      await store.users.updateOne({ _id: user._id }, { $set: { passwordHash, adminReset: null, token: null, invite: null } });
      await store.sessions.deleteMany({ userId: user._id });
    });
    return { ok: true };
  });

  app.put('/api/auth/language', { config: { access: 'staff' } }, async (req) => {
    const { language } = z.object({ language: z.enum(LANGS) }).parse(req.body);
    await store.users.updateOne({ _id: req.user!._id }, { $set: { language } });
    return { ok: true };
  });

  app.post('/api/auth/password', { config: { access: 'staff', ...limit } }, async (req) => {
    const { current, password } = z.object({ current: z.string().max(200), password: zPassword }).parse(req.body);
    const user = req.user!;
    if (!(await verifyPassword(current, user.passwordHash))) throw new HttpError(400, 'Le mot de passe actuel est incorrect');
    await store.users.updateOne({ _id: user._id }, { $set: { passwordHash: await hashPassword(password), adminReset: null, token: null, invite: null } });
    await store.sessions.deleteMany({ userId: user._id, _id: { $ne: req.sessionId! } });
    return { ok: true };
  });

  /* ---------- Double authentification ---------- */
  const zCurrent = z.object({ password: z.string().max(200) });
  const assertPassword = async (user: UserDoc, password: string) => {
    if (!(await verifyPassword(password, user.passwordHash))) throw new HttpError(400, 'Le mot de passe actuel est incorrect');
  };
  const own = { config: { access: 'staff' as const, ...limit } };

  /** Propose un secret. Rien n'est enregistré tant qu'un premier code ne l'a pas confirmé. */
  app.post('/api/auth/totp/setup', own, async (req) => {
    const { password } = zCurrent.parse(req.body);
    await assertPassword(req.user!, password);
    if (req.user!.totp) throw new HttpError(409, 'La double authentification est déjà active');
    const secret = newSecret();
    const { siteName } = await getSettings(store);
    return { secret, uri: otpauthUri(secret, req.user!.email, siteName) };
  });

  app.post('/api/auth/totp/enable', own, async (req) => {
    const { password, secret, code } = zCurrent.extend({ secret: z.string().regex(/^[A-Z2-7]{32}$/, 'Secret invalide'), code: z.string().max(20) }).parse(req.body);
    const user = req.user!;
    await assertPassword(user, password);
    if (user.totp) throw new HttpError(409, 'La double authentification est déjà active');
    const step = verifyTotp(secret, code.replace(/\s/g, ''), currentStep() - 2);
    if (step === null) throw new HttpError(400, "Code incorrect. Vérifiez l'heure du téléphone et du serveur.");
    const recoveryCodes = newRecoveryCodes();
    await store.users.updateOne({ _id: user._id }, { $set: { totp: { secret, lastStep: step, recovery: recoveryCodes.map(hashRecovery) } } });
    await store.sessions.deleteMany({ userId: user._id, _id: { $ne: req.sessionId! } });
    return { recoveryCodes };
  });

  app.post('/api/auth/totp/disable', own, async (req) => {
    const { password } = zCurrent.parse(req.body);
    await assertPassword(req.user!, password);
    await store.users.updateOne({ _id: req.user!._id }, { $set: { totp: null } });
    return { ok: true };
  });

  /* ---------- Gestion des utilisateurs ---------- */
  const admin = { config: { access: 'admin' as const } };
  const assertAnotherAdmin = async (id: string) => {
    if (!(await store.users.findOne({ roles: 'admin', _id: { $ne: id } }))) throw new HttpError(409, 'Il doit rester au moins un administrateur');
  };

  app.get('/api/users', admin, async () => (await store.users.find().sort({ name: 1 }).toArray()).map(publicUser));

  const zInvite = z.enum(['password', 'link']);
  const assertLinks = (mode: 'password' | 'link') => {
    if (mode === 'link' && !canReset()) throw new HttpError(409, "Le lien d'activation demande l'envoi de courriels et l'adresse publique du site");
  };

  /**
   * Remplace le mot de passe par un secret à usage limité et l'envoie à la personne. Le mot de passe temporaire
   * n'est rendu à l'administrateur que s'il n'est pas parti par courriel.
   */
  const invite = async (user: UserDoc, mode: 'password' | 'link', log: FastifyBaseLogger) => {
    const temporary = randomBytes(mode === 'password' ? 12 : 32).toString('base64url');
    const staff = isStaff(user.roles);
    const link = newToken(INVITE_DAYS * 24 * 60);
    const set = {
      passwordHash: await hashPassword(temporary),
      invite: { expiresAt: link.stored.expiresAt },
      token: mode === 'link' && !staff ? link.stored : null,
      adminReset: mode === 'link' && staff ? link.stored : null,
    };
    await store.users.updateOne({ _id: user._id }, { $set: set });

    let emailSent = false;
    const { send } = mailer;
    if (send) {
      try {
        const { siteName } = await getSettings(store);
        const t = createT(user.language ?? (await siteLang(store)));
        const page = staff ? '/admin/' : '/espace-membre/connexion';
        const body = mode === 'link'
          ? `${t('Un compte a été créé pour vous. Pour choisir votre mot de passe :')}\n${env.publicUrl}${staff ? `/admin/reinitialiser#${link.token}` : `/espace-membre/confirmer?jeton=${link.token}`}\n\n${t("Ce lien est valable {n} jours et ne sert qu'une fois.", { n: INVITE_DAYS })}\n`
          : `${t('Un compte a été créé pour vous.')}\n\n${env.publicUrl ? `${t('Connexion : {url}', { url: env.publicUrl + page })}\n` : ''}${t('Courriel : {email}', { email: user.email })}\n${t('Mot de passe temporaire : {password}', { password: temporary })}\n\n${t('Vous devrez le remplacer à la première connexion. Il est valable {n} jours.', { n: INVITE_DAYS })}\n`;
        await send(memberMail(siteName, user.email, t('Invitation'), body));
        emailSent = true;
      } catch (e) {
        log.warn(e, 'Courriel de compte non envoyé');
      }
    }
    return { ...publicUser({ ...user, ...set }), emailSent, ...(mode === 'password' && !emailSent && { temporaryPassword: temporary }) };
  };

  app.post('/api/users', admin, async (req) => {
    const body = z.object({ name: zUserName, email: zEmail, password: z.string().max(200).default(''), roles: zRoles, phone: zPhone.optional(), invite: zInvite.optional() }).parse(req.body);
    if (body.roles.includes('membre')) assertMembers();
    if (body.invite) assertLinks(body.invite);
    // Avec une invitation, le mot de passe saisi est ignoré : le compte en reçoit un que personne n'a choisi.
    const password = body.invite ? randomBytes(32).toString('base64url') : z.object({ password: zPassword }).parse(body).password;
    const user = await lock(() => createUser({ ...body, password }));
    return body.invite ? invite(user, body.invite, req.log) : publicUser(user);
  });

  app.post<{ Params: { id: string } }>('/api/users/:id/invite', admin, async (req) => {
    const { mode } = z.object({ mode: zInvite }).parse(req.body);
    const { id } = req.params;
    if (id === req.user!._id) throw new HttpError(409, 'Changez votre mot de passe dans « Mon compte »');
    assertLinks(mode);
    const user = await store.users.findOne({ _id: id });
    if (!user) throw notFound('Utilisateur');
    if (user.status === 'pending' || user.status === 'unconfirmed') throw new HttpError(409, "Ce compte n'est pas encore actif");
    const result = await invite(user, mode, req.log);
    await store.sessions.deleteMany({ userId: id });
    return result;
  });

  app.put<{ Params: { id: string } }>('/api/users/:id', admin, async (req) => {
    const { id } = req.params;
    const body = z.object({ name: zUserName, email: zEmail, roles: zRoles, password: z.union([zPassword, z.literal('')]).default(''), phone: zPhone.optional() }).parse(req.body);
    return lock(async () => {
      const user = await store.users.findOne({ _id: id });
      if (!user) throw notFound('Utilisateur');
      if (!body.roles.includes('admin')) await assertAnotherAdmin(id);
      const member = body.roles.includes('membre');
      if (member && !user.roles.includes('membre')) assertMembers();
      if (await store.users.findOne({ email: body.email, _id: { $ne: id } })) throw new HttpError(409, 'Cette adresse courriel est déjà utilisée');
      // Un compte d'administration est toujours actif : « il doit rester un administrateur » en dépend.
      const next: UserDoc = { ...user, ...(!member ? { status: 'active' as const, token: null } : {}), name: body.name, email: body.email, phone: body.phone ?? user.phone, roles: body.roles, passwordHash: body.password ? await hashPassword(body.password) : user.passwordHash, ...((body.password || body.email !== user.email) && { adminReset: null }) };
      const newEmail = body.email !== user.email;
      // Un ancien lien ne doit plus servir; un mot de passe temporaire parti à la mauvaise adresse non plus.
      if (body.password || newEmail) next.token = null;
      if (body.password) next.invite = null;
      else if (newEmail && user.invite) next.passwordHash = await hashPassword(randomBytes(32).toString('base64url'));
      await store.users.replaceOne({ _id: id }, next);
      if (body.password) await store.sessions.deleteMany({ userId: id, _id: { $ne: req.sessionId! } });
      return publicUser(next);
    });
  });

  app.post<{ Params: { id: string } }>('/api/users/:id/approve', { config: { access: 'admin', feature: 'members' } }, async (req) => {
    const user = await store.users.findOneAndUpdate({ _id: req.params.id, status: 'pending' }, { $set: { status: 'active' } }, { returnDocument: 'after' });
    if (!user) throw new HttpError(409, "Ce compte n'attend pas d'approbation");
    const { send } = mailer;
    if (send) {
      const { siteName } = await getSettings(store);
      const t = createT(user.language ?? (await siteLang(store)));
      const link = env.publicUrl ? `\n${t('Connexion : {url}', { url: `${env.publicUrl}/espace-membre/connexion` })}\n` : '';
      void send(memberMail(siteName, user.email, t('Compte approuvé'), `${t('Votre compte est approuvé : vous pouvez vous connecter.')}\n${link}`)).catch((e: unknown) => req.log.warn(e, 'Courriel de compte non envoyé'));
    }
    return publicUser(user);
  });

  /** Pour un utilisateur qui a perdu son téléphone et ses codes de secours. */
  app.delete<{ Params: { id: string } }>('/api/users/:id/totp', admin, async (req) => {
    const { id } = req.params;
    if (id === req.user!._id) throw new HttpError(409, 'Désactivez la vôtre dans « Mon compte »');
    if (!(await store.users.findOne({ _id: id }))) throw notFound('Utilisateur');
    await store.users.updateOne({ _id: id }, { $set: { totp: null } });
    return { ok: true };
  });

  app.delete<{ Params: { id: string } }>('/api/users/:id', admin, async (req) =>
    lock(async () => {
      const { id } = req.params;
      if (id === req.user!._id) throw new HttpError(409, 'Vous ne pouvez pas supprimer votre propre compte');
      await assertAnotherAdmin(id);
      if (!(await store.users.deleteOne({ _id: id })).deletedCount) throw notFound('Utilisateur');
      await store.sessions.deleteMany({ userId: id });
      await forgetAiUser(store, id);
      return { ok: true };
    }),
  );

  return { authenticate, sendAdminReset };
}
