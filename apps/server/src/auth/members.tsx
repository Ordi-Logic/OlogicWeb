import { createHash, randomBytes } from 'node:crypto';
import type { FastifyBaseLogger, FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { ReactNode } from 'react';
import { z } from 'zod';
import { createT, isStaff, newId, zEmail, zPassword, zPhone, msg, prefixed, type T } from '@ologic/shared';
import { createLock, HttpError } from '../errors';
import type { Env } from '../env';
import type { License } from '../license';
import type { Mailings } from '../mailings';
import { memberMail, type Mailer } from '../mail';
import { pageLang, translateIssue } from '../i18n';
import { getSettings } from '../render/context';
import type { Store, UserDoc } from '../store';
import { hashPassword, verifyPassword } from './passwords';
import { closeSession, openSession, sessionUser } from './plugin';
import { SAME_PASSWORD, type Authenticate } from './routes';

const zName = z.string().trim().min(1, 'Nom requis').max(200);
export const LOGIN_PATH = '/espace-membre/connexion';
const TOKEN_HOURS = 48;
const MAX_UNCONFIRMED = 500;
type Applicant = { name: string; email: string; phone?: string };
const EXPIRES = msg("Ce lien est valable {n} heures. Si vous n'avez rien demandé, ignorez ce message.");
const digest = (token: string) => createHash('sha256').update(token).digest('hex');
/** Seulement un chemin de ce site. */
export const safePath = (v: unknown, fallback: string) => (typeof v === 'string' && /^\/(?![/\\])[^\s\\]*$/.test(v) ? v : fallback);

/** `head` : ce qu'une page publique, référencée par les moteurs de recherche, précise sur elle-même. */
export type SendView = (req: FastifyRequest, reply: FastifyReply, title: string, children: ReactNode, head?: { noindex?: boolean; description?: string; image?: string; canonical?: string; jsonLd?: object }) => Promise<FastifyReply>;

const Field = ({ label, name, type = 'text', value, autoComplete, help, required = true }: { label: string; name: string; type?: string; value?: string; autoComplete?: string; help?: string; required?: boolean }) => (
  <div className="ol-field">
    <label htmlFor={`m-${name}`}>{label}</label>
    <input id={`m-${name}`} name={name} type={type} defaultValue={value} autoComplete={autoComplete} required={required} />
    {help && <small>{help}</small>}
  </div>
);
const Note = ({ children, error }: { children: ReactNode; error?: boolean }) => <p className="ol-form-status" role={error ? 'alert' : 'status'} data-state={error ? 'error' : 'ok'}>{children}</p>;
const Submit = ({ children }: { children: ReactNode }) => <button type="submit" className="ol-button ol-button-solid">{children}</button>;

export function registerMembers(app: FastifyInstance, { store, env, mailer, mailings, authenticate, sendAdminReset, view, license }: { store: Store; env: Env; mailer: Mailer; mailings: Mailings; authenticate: Authenticate; sendAdminReset: (user: UserDoc, log: FastifyBaseLogger) => Promise<void>; view: SendView; license: Pick<License, 'has'> }) {
  const lock = createLock();
  // Sans PUBLIC_URL, un en-tête Host falsifié détournerait les liens envoyés.
  const canMail = () => Boolean(mailer.send && env.publicUrl);
  const canRegister = async () => license.has('members') && (await getSettings(store)).registration;
  const limit = (max: number) => ({ config: { rateLimit: { max, timeWindow: '1 minute' } }, bodyLimit: 16 * 1024 });
  const body = (req: FastifyRequest) => (req.body ?? {}) as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === 'string' ? v : '');
  /** Les liens restent dans la langue visitée. */
  const at = (req: FastifyRequest, path: string) => prefixed(req.raw.olLang ? `/${req.raw.olLang}` : '', path);
  const tOf = async (req: FastifyRequest) => createT(await pageLang(store, req));
  const issue = async (req: FastifyRequest, e: z.ZodError) => translateIssue(await pageLang(store, req), e.issues[0].message);
  const assertMail = () => {
    if (!canMail()) throw new HttpError(404, "L'envoi de courriels n'est pas configuré");
  };

  /** Sans attendre : la durée de la réponse ne doit pas révéler si l'adresse est connue. */
  const send = (req: FastifyRequest, to: string, write: (t: T) => [subject: string, text: string]) => {
    void Promise.all([getSettings(store), tOf(req)])
      .then(([{ siteName }, t]) => mailer.send?.(memberMail(siteName, to, ...write(t))))
      .catch((e: unknown) => req.log.warn(e, 'Courriel de compte non envoyé'));
  };
  const newToken = () => {
    const token = randomBytes(32).toString('base64url');
    return { token, stored: { hash: digest(token), expiresAt: new Date(Date.now() + TOKEN_HOURS * 3600_000).toISOString() } };
  };
  const passwordLink = (req: FastifyRequest, token: string) => `${env.publicUrl}${at(req, '/espace-membre/confirmer')}?jeton=${token}`;
  const byToken = async (token: string) => (token ? store.users.findOne({ 'token.hash': digest(token), 'token.expiresAt': { $gt: new Date().toISOString() } }) : null);

  /* ---------- Compte ---------- */
  const account = async (req: FastifyRequest, reply: FastifyReply, user: UserDoc, note?: { text: string; error?: boolean }) => {
    const t = await tOf(req);
    const subscribed = user.roles.includes('membre') && !(await mailings.optedOut(user.email));
    return view(req, reply, t('Mon compte'), (
      <>
        {note && <Note error={note.error}>{note.text}</Note>}
        <p>{user.email}</p>
        <form className="ol-member" method="post" action={at(req, '/espace-membre/profil')}>
          <Field label={t('Nom')} name="name" autoComplete="name" value={user.name} />
          <Field label={t('Téléphone (facultatif)')} name="phone" type="tel" autoComplete="tel" value={user.phone} required={false} />
          <Submit>{t('Enregistrer mon profil')}</Submit>
        </form>
        {/* Un compte d'administration change son mot de passe dans l'administration. */}
        {user.roles.includes('membre') ? (
          <>
            <h2>{t('Changer le mot de passe')}</h2>
            <form className="ol-member" method="post" action={at(req, '/espace-membre/profil/mot-de-passe')}>
              <Field label={t('Mot de passe actuel')} name="current" type="password" autoComplete="current-password" />
              <Field label={t('Nouveau mot de passe')} name="password" type="password" autoComplete="new-password" help={t('Au moins 10 caractères.')} />
              <Field label={t('Répéter le nouveau mot de passe')} name="again" type="password" autoComplete="new-password" />
              <Submit>{t('Changer le mot de passe')}</Submit>
            </form>
            <h2>{t('Courriels du site')}</h2>
            <form className="ol-member" method="post" action={at(req, '/espace-membre/profil/courriels')}>
              <label className="ol-check"><input type="checkbox" name="recevoir" defaultChecked={subscribed} /> {t('Recevoir les messages envoyés aux membres')}</label>
              <Submit>{t('Enregistrer mon choix')}</Submit>
            </form>
          </>
        ) : <p><a href="/admin/compte">{t('Mot de passe et double authentification')}</a></p>}
        <p><a href={at(req, '/')}>{t('Aller sur le site')}</a></p>
        <form className="ol-member" method="post" action={at(req, '/espace-membre/deconnexion')}><Submit>{t('Se déconnecter')}</Submit></form>
      </>
    ));
  };
  app.get('/espace-membre', async (req, reply) => {
    const user = await sessionUser(store, req);
    return user ? account(req, reply, user) : reply.redirect(LOGIN_PATH, 302);
  });
  app.post('/espace-membre/profil', limit(10), async (req, reply) => {
    const user = await sessionUser(store, req);
    if (!user) return reply.redirect(LOGIN_PATH, 303);
    const parsed = z.object({ name: zName, phone: zPhone.optional() }).safeParse(body(req));
    if (!parsed.success) {
      reply.code(400);
      return account(req, reply, user, { text: await issue(req, parsed.error), error: true });
    }
    const profile = { name: parsed.data.name, phone: parsed.data.phone ?? user.phone ?? '' };
    await store.users.updateOne({ _id: user._id }, { $set: profile });
    return account(req, reply, { ...user, ...profile }, { text: (await tOf(req))('Profil enregistré.') });
  });
  app.post('/espace-membre/profil/courriels', limit(10), async (req, reply) => {
    const user = await sessionUser(store, req);
    if (!user || !user.roles.includes('membre')) return reply.redirect(user ? '/espace-membre' : LOGIN_PATH, 303);
    await mailings.setOptOut(user.email, body(req).recevoir !== 'on');
    return account(req, reply, user, { text: (await tOf(req))('Choix enregistré.') });
  });
  app.post('/espace-membre/profil/mot-de-passe', limit(5), async (req, reply) => {
    const user = await sessionUser(store, req);
    if (!user || !user.roles.includes('membre')) return reply.redirect(user ? '/espace-membre' : LOGIN_PATH, 303);
    const b = body(req);
    const password = zPassword.safeParse(b.password);
    const t = await tOf(req);
    const error = !(await verifyPassword(str(b.current).slice(0, 200), user.passwordHash)) ? t('Le mot de passe actuel est incorrect.')
      : !password.success ? await issue(req, password.error)
      : b.password !== b.again ? t('Les deux mots de passe diffèrent.') : '';
    if (error) {
      reply.code(400);
      return account(req, reply, user, { text: error, error: true });
    }
    await store.users.updateOne({ _id: user._id }, { $set: { passwordHash: await hashPassword(password.data!), token: null, invite: null } });
    await store.sessions.deleteMany({ userId: user._id, _id: { $ne: req.sessionId! } });
    return account(req, reply, user, { text: t('Mot de passe changé.') });
  });
  app.post('/espace-membre/deconnexion', async (req, reply) => {
    await sessionUser(store, req);
    await closeSession(store, req, reply);
    return reply.redirect('/', 303);
  });

  /* ---------- Connexion ---------- */
  const loginView = async (req: FastifyRequest, reply: FastifyReply, v: { email?: string; next: string; error?: string; totp?: boolean }) => {
    const t = await tOf(req);
    return view(req, reply, t('Connexion'), (
      <>
        <form className="ol-member" method="post" action={at(req, LOGIN_PATH)}>
          {v.error && <Note error>{v.error}</Note>}
          <input type="hidden" name="suite" value={v.next} />
          <Field label={t('Courriel')} name="email" type="email" autoComplete="username" value={v.email} />
          <Field label={t('Mot de passe')} name="password" type="password" autoComplete="current-password" />
          {v.totp && <Field label={t('Code de vérification')} name="code" autoComplete="one-time-code" />}
          <Submit>{t('Se connecter')}</Submit>
        </form>
        {canMail() && <p><a href={at(req, '/espace-membre/mot-de-passe')}>{t('Mot de passe oublié')}</a></p>}
        {(await canRegister()) && <p><a href={at(req, '/espace-membre/inscription')}>{t('Créer un compte')}</a></p>}
      </>
    ));
  };

  app.get<{ Querystring: { suite?: string } }>(LOGIN_PATH, async (req, reply) => loginView(req, reply, { next: safePath(req.query.suite, '/espace-membre') }));
  app.post(LOGIN_PATH, limit(10), async (req, reply) => {
    const b = body(req);
    const email = str(b.email).trim().toLowerCase().slice(0, 200);
    const next = safePath(b.suite, '/espace-membre');
    try {
      const { user, choose } = await authenticate(email, str(b.password).slice(0, 200), str(b.code).slice(0, 40), 'site');
      if (!user) return reply.redirect(at(req, choose), 303);
      await openSession(store, reply, user._id);
      return reply.redirect(next, 303);
    } catch (e) {
      if (!(e instanceof HttpError)) throw e;
      reply.code(e.statusCode);
      return loginView(req, reply, { email, next, error: e.localized(await pageLang(store, req)), totp: Boolean((e.details as { totp?: boolean } | undefined)?.totp) });
    }
  });

  /* ---------- Inscription ---------- */
  const assertOpen = async () => {
    if (!(await canRegister())) throw new HttpError(404, "Les inscriptions ne sont pas ouvertes");
  };
  const registerForm = async (req: FastifyRequest, reply: FastifyReply, error?: string) => {
    const t = await tOf(req);
    return view(req, reply, t('Créer un compte'), (
      <form className="ol-member" method="post" action={at(req, '/espace-membre/inscription')}>
        {error && <Note error>{error}</Note>}
        <p>{canMail() ? t('Vous recevrez un courriel pour confirmer votre adresse et choisir un mot de passe. Un administrateur devra ensuite approuver votre compte.') : t('Un administrateur devra approuver votre compte avant votre première connexion.')}</p>
        <div className="ol-hp" aria-hidden="true"><label>{t('Ne pas remplir')} <input type="text" name="_site_web" tabIndex={-1} autoComplete="off" /></label></div>
        <Field label={t('Nom')} name="name" autoComplete="name" />
        <Field label={t('Courriel')} name="email" type="email" autoComplete="email" />
        <Field label={t('Téléphone (facultatif)')} name="phone" type="tel" autoComplete="tel" required={false} />
        {!canMail() && (
          <>
            <Field label={t('Mot de passe')} name="password" type="password" autoComplete="new-password" help={t('Au moins 10 caractères.')} />
            <Field label={t('Répéter le mot de passe')} name="again" type="password" autoComplete="new-password" />
          </>
        )}
        <Submit>{t('Créer mon compte')}</Submit>
      </form>
    ));
  };
  const checkMailView = async (req: FastifyRequest, reply: FastifyReply) => {
    const t = await tOf(req);
    return view(req, reply, t('Consultez vos courriels'), <p>{t("Si l'adresse le permet, un message vient d'y être envoyé. Le lien qu'il contient est valable {n} heures.", { n: TOKEN_HOURS })}</p>);
  };

  const newMember = ({ name, email, phone }: Applicant, passwordHash: string): UserDoc => ({ _id: newId(), name, email, ...(phone && { phone }), roles: ['membre'], passwordHash, createdAt: new Date().toISOString(), lastLoginAt: null });
  const assertRoom = async (status: 'unconfirmed' | 'pending') => {
    if ((await store.users.countDocuments({ status })) >= MAX_UNCONFIRMED) throw new HttpError(429, 'Trop de demandes en attente. Réessayez plus tard.');
  };

  /** Sans courriel : le mot de passe est choisi tout de suite, et l'approbation reste le seul contrôle. */
  const registerDirect = async (req: FastifyRequest, reply: FastifyReply, who: Applicant) => {
    const b = body(req);
    const password = zPassword.safeParse(b.password);
    const t = await tOf(req);
    const error = !password.success ? await issue(req, password.error) : b.password !== b.again ? t('Les deux mots de passe diffèrent.') : '';
    if (error) {
      reply.code(400);
      return registerForm(req, reply, error);
    }
    // Calculé même pour une adresse connue : la durée de la réponse ne doit pas la révéler.
    const passwordHash = await hashPassword(password.data!);
    await lock(async () => {
      if (await store.users.findOne({ email: who.email })) return;
      await assertRoom('pending');
      await store.users.insertOne({ ...newMember(who, passwordHash), status: 'pending' });
    });
    return view(req, reply, t('Demande enregistrée'), <p>{t('Un administrateur doit maintenant approuver votre compte. Vous pourrez ensuite')} <a href={at(req, LOGIN_PATH)}>{t('vous connecter')}</a>.</p>);
  };

  app.get('/espace-membre/inscription', async (req, reply) => {
    await assertOpen();
    return registerForm(req, reply);
  });
  app.post('/espace-membre/inscription', limit(5), async (req, reply) => {
    await assertOpen();
    const b = body(req);
    if (b._site_web) return checkMailView(req, reply);
    const parsed = z.object({ name: zName, email: zEmail, phone: zPhone.optional() }).safeParse(b);
    if (!parsed.success) {
      reply.code(400);
      return registerForm(req, reply, await issue(req, parsed.error));
    }
    const { name, email, phone } = parsed.data;
    if (!canMail()) return registerDirect(req, reply, parsed.data);
    await lock(async () => {
      await store.users.deleteMany({ status: 'unconfirmed', 'token.expiresAt': { $lt: new Date().toISOString() } });
      const known = await store.users.findOne({ email });
      if (known && known.status !== 'unconfirmed') {
        return send(req, email, (t) => [t('Vous avez déjà un compte'), `${t('Une inscription a été demandée avec votre adresse, qui a déjà un compte.')}\n\n${t('Connexion : {url}', { url: env.publicUrl + at(req, LOGIN_PATH) })}\n`]);
      }
      const { token, stored } = newToken();
      if (known) await store.users.updateOne({ _id: known._id }, { $set: { name, phone: phone ?? '', token: stored } });
      else {
        await assertRoom('unconfirmed');
        await store.users.insertOne({ ...newMember(parsed.data, await hashPassword(randomBytes(32).toString('hex'))), status: 'unconfirmed', token: stored });
      }
      send(req, email, (t) => [t('Confirmez votre adresse'), `${t('Pour confirmer votre adresse et choisir votre mot de passe :')}\n${passwordLink(req, token)}\n\n${t(EXPIRES, { n: TOKEN_HOURS })}\n`]);
    });
    return checkMailView(req, reply);
  });

  /* ---------- Mot de passe oublié ---------- */
  app.get('/espace-membre/mot-de-passe', async (req, reply) => {
    assertMail();
    const t = await tOf(req);
    return view(req, reply, t('Mot de passe oublié'), (
      <form className="ol-member" method="post" action={at(req, '/espace-membre/mot-de-passe')}>
        <Field label={t('Courriel')} name="email" type="email" autoComplete="email" />
        <Submit>{t('Recevoir un lien')}</Submit>
      </form>
    ));
  });
  app.post('/espace-membre/mot-de-passe', limit(5), async (req, reply) => {
    assertMail();
    const email = str(body(req).email).trim().toLowerCase();
    const user = await store.users.findOne({ email });
    // Un compte d'administration reçoit le même lien, plus court, que depuis l'administration.
    if (user && isStaff(user.roles)) await sendAdminReset(user, req.log);
    else if (user && user.status !== 'unconfirmed') {
      const { token, stored } = newToken();
      await store.users.updateOne({ _id: user._id }, { $set: { token: stored } });
      send(req, user.email, (t) => [t('Nouveau mot de passe'), `${t('Pour choisir un nouveau mot de passe :')}\n${passwordLink(req, token)}\n\n${t(EXPIRES, { n: TOKEN_HOURS })}\n`]);
    }
    return checkMailView(req, reply);
  });

  /* ---------- Lien reçu par courriel ---------- */
  const expired = async (req: FastifyRequest, reply: FastifyReply) => {
    reply.code(410);
    const t = await tOf(req);
    return view(req, reply, t('Lien expiré'), <p>{t("Ce lien n'est plus valable.")} <a href={at(req, '/espace-membre/mot-de-passe')}>{t('En demander un autre')}</a> {t('ou')} <a href={at(req, '/espace-membre/inscription')}>{t("recommencer l'inscription")}</a>.</p>);
  };
  // Le mot de passe est choisi ici, et non à l'inscription : inscrire l'adresse d'autrui ne donne aucun accès.
  const passwordForm = async (req: FastifyRequest, reply: FastifyReply, token: string, error?: string) => {
    const t = await tOf(req);
    return view(req, reply, t('Choisir un mot de passe'), (
      <form className="ol-member" method="post" action={at(req, '/espace-membre/confirmer')}>
        {error && <Note error>{error}</Note>}
        <input type="hidden" name="jeton" value={token} />
        <Field label={t('Mot de passe')} name="password" type="password" autoComplete="new-password" help={t('Au moins 10 caractères.')} />
        <Field label={t('Répéter le mot de passe')} name="again" type="password" autoComplete="new-password" />
        <Submit>{t('Enregistrer')}</Submit>
      </form>
    ));
  };

  app.get<{ Querystring: { jeton?: string } }>('/espace-membre/confirmer', async (req, reply) => {
    const token = str(req.query.jeton);
    reply.header('referrer-policy', 'no-referrer');
    return (await byToken(token)) ? passwordForm(req, reply, token) : expired(req, reply);
  });
  app.post('/espace-membre/confirmer', limit(10), async (req, reply) => {
    const b = body(req);
    const token = str(b.jeton);
    const known = await byToken(token);
    if (!known) return expired(req, reply);
    const password = zPassword.safeParse(b.password);
    const t = await tOf(req);
    const error = !password.success ? await issue(req, password.error) : b.password !== b.again ? t('Les deux mots de passe diffèrent.')
      : known.invite && (await verifyPassword(password.data, known.passwordHash)) ? t(SAME_PASSWORD) : '';
    if (error) {
      reply.code(400);
      return passwordForm(req, reply, token, error);
    }
    const passwordHash = await hashPassword(password.data!);
    const before = await lock(async () => {
      const user = await byToken(token);
      if (!user) return null;
      await store.users.updateOne({ _id: user._id }, { $set: { passwordHash, token: null, adminReset: null, invite: null, ...(user.status === 'unconfirmed' ? { status: 'pending' as const } : {}) } });
      await store.sessions.deleteMany({ userId: user._id });
      return user;
    });
    if (!before) return expired(req, reply);
    if (before.status !== 'unconfirmed') return view(req, reply, t('Mot de passe enregistré'), <p><a href={at(req, LOGIN_PATH)}>{t('Se connecter')}</a></p>);
    if (canMail())
      for (const admin of await store.users.find({ roles: 'admin' }).toArray())
        send(req, admin.email, (site) => {
          const t = admin.language ? createT(admin.language) : site;
          return [t('Compte à approuver'), `${t('{name} ({email}) a confirmé son adresse et attend votre approbation :', { name: before.name, email: before.email })}\n${env.publicUrl}/admin/utilisateurs\n`];
        });
    return view(req, reply, t('Adresse confirmée'), <p>{t('Un administrateur doit maintenant approuver votre compte. Vous recevrez un courriel quand ce sera fait.')}</p>);
  });
}
