import { createHash, randomBytes } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { ReactNode } from 'react';
import { z } from 'zod';
import { newId, zEmail, zPassword } from '@ologic/shared';
import { createLock, HttpError } from '../errors';
import type { Env } from '../env';
import { memberMail, type Mailer } from '../mail';
import { getSettings } from '../render/context';
import type { Store, UserDoc } from '../store';
import { hashPassword, verifyPassword } from './passwords';
import { closeSession, openSession, sessionUser } from './plugin';
import type { Authenticate } from './routes';

const zName = z.string().trim().min(1, 'Nom requis').max(200);
export const LOGIN_PATH = '/espace-membre/connexion';
const TOKEN_HOURS = 48;
const MAX_UNCONFIRMED = 500;
const digest = (token: string) => createHash('sha256').update(token).digest('hex');
/** Seulement un chemin de ce site. */
export const safePath = (v: unknown, fallback: string) => (typeof v === 'string' && /^\/(?![/\\])[^\s\\]*$/.test(v) ? v : fallback);

export type SendView = (req: FastifyRequest, reply: FastifyReply, title: string, children: ReactNode) => Promise<FastifyReply>;

const Field = ({ label, name, type = 'text', value, autoComplete, help, required = true }: { label: string; name: string; type?: string; value?: string; autoComplete?: string; help?: string; required?: boolean }) => (
  <div className="ol-field">
    <label htmlFor={`m-${name}`}>{label}</label>
    <input id={`m-${name}`} name={name} type={type} defaultValue={value} autoComplete={autoComplete} required={required} />
    {help && <small>{help}</small>}
  </div>
);
const Note = ({ children, error }: { children: ReactNode; error?: boolean }) => <p className="ol-form-status" role={error ? 'alert' : 'status'} data-state={error ? 'error' : 'ok'}>{children}</p>;
const Submit = ({ children }: { children: ReactNode }) => <button type="submit" className="ol-button ol-button-solid">{children}</button>;

export function registerMembers(app: FastifyInstance, { store, env, mailer, authenticate, view }: { store: Store; env: Env; mailer: Mailer; authenticate: Authenticate; view: SendView }) {
  const lock = createLock();
  // Sans PUBLIC_URL, un en-tête Host falsifié détournerait les liens envoyés.
  const canMail = () => Boolean(mailer.send && env.publicUrl);
  const canRegister = async () => (await getSettings(store)).registration;
  const limit = (max: number) => ({ config: { rateLimit: { max, timeWindow: '1 minute' } }, bodyLimit: 16 * 1024 });
  const body = (req: FastifyRequest) => (req.body ?? {}) as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === 'string' ? v : '');
  const assertMail = () => {
    if (!canMail()) throw new HttpError(404, "L'envoi de courriels n'est pas configuré");
  };

  /** Sans attendre : la durée de la réponse ne doit pas révéler si l'adresse est connue. */
  const send = (req: FastifyRequest, to: string, subject: string, text: string) => {
    void getSettings(store)
      .then(({ siteName }) => mailer.send?.(memberMail(siteName, to, subject, text)))
      .catch((e: unknown) => req.log.warn(e, 'Courriel de compte non envoyé'));
  };
  const newToken = () => {
    const token = randomBytes(32).toString('base64url');
    return { token, stored: { hash: digest(token), expiresAt: new Date(Date.now() + TOKEN_HOURS * 3600_000).toISOString() } };
  };
  const passwordLink = (token: string) => `${env.publicUrl}/espace-membre/confirmer?jeton=${token}`;
  const byToken = async (token: string) => (token ? store.users.findOne({ 'token.hash': digest(token), 'token.expiresAt': { $gt: new Date().toISOString() } }) : null);

  /* ---------- Compte ---------- */
  const account = (req: FastifyRequest, reply: FastifyReply, user: UserDoc, note?: { text: string; error?: boolean }) =>
    view(req, reply, 'Mon compte', (
      <>
        {note && <Note error={note.error}>{note.text}</Note>}
        <p>{user.email}</p>
        <form className="ol-member" method="post" action="/espace-membre/profil">
          <Field label="Nom" name="name" autoComplete="name" value={user.name} />
          <Submit>Enregistrer le nom</Submit>
        </form>
        {/* Un compte d'administration change son mot de passe dans l'administration. */}
        {user.role === 'membre' ? (
          <>
            <h2>Changer le mot de passe</h2>
            <form className="ol-member" method="post" action="/espace-membre/profil/mot-de-passe">
              <Field label="Mot de passe actuel" name="current" type="password" autoComplete="current-password" />
              <Field label="Nouveau mot de passe" name="password" type="password" autoComplete="new-password" help="Au moins 10 caractères." />
              <Field label="Répéter le nouveau mot de passe" name="again" type="password" autoComplete="new-password" />
              <Submit>Changer le mot de passe</Submit>
            </form>
          </>
        ) : <p><a href="/admin/compte">Mot de passe et double authentification</a></p>}
        <p><a href="/">Aller sur le site</a></p>
        <form className="ol-member" method="post" action="/espace-membre/deconnexion"><Submit>Se déconnecter</Submit></form>
      </>
    ));
  app.get('/espace-membre', async (req, reply) => {
    const user = await sessionUser(store, req);
    return user ? account(req, reply, user) : reply.redirect(LOGIN_PATH, 302);
  });
  app.post('/espace-membre/profil', limit(10), async (req, reply) => {
    const user = await sessionUser(store, req);
    if (!user) return reply.redirect(LOGIN_PATH, 303);
    const name = zName.safeParse(body(req).name);
    if (!name.success) {
      reply.code(400);
      return account(req, reply, user, { text: name.error.issues[0].message, error: true });
    }
    await store.users.updateOne({ _id: user._id }, { $set: { name: name.data } });
    return account(req, reply, { ...user, name: name.data }, { text: 'Nom enregistré.' });
  });
  app.post('/espace-membre/profil/mot-de-passe', limit(5), async (req, reply) => {
    const user = await sessionUser(store, req);
    if (!user || user.role !== 'membre') return reply.redirect(user ? '/espace-membre' : LOGIN_PATH, 303);
    const b = body(req);
    const password = zPassword.safeParse(b.password);
    const error = !(await verifyPassword(str(b.current).slice(0, 200), user.passwordHash)) ? 'Le mot de passe actuel est incorrect.'
      : !password.success ? password.error.issues[0].message
      : b.password !== b.again ? 'Les deux mots de passe diffèrent.' : '';
    if (error) {
      reply.code(400);
      return account(req, reply, user, { text: error, error: true });
    }
    await store.users.updateOne({ _id: user._id }, { $set: { passwordHash: await hashPassword(password.data!) } });
    await store.sessions.deleteMany({ userId: user._id, _id: { $ne: req.sessionId! } });
    return account(req, reply, user, { text: 'Mot de passe changé.' });
  });
  app.post('/espace-membre/deconnexion', async (req, reply) => {
    await sessionUser(store, req);
    await closeSession(store, req, reply);
    return reply.redirect('/', 303);
  });

  /* ---------- Connexion ---------- */
  const loginView = async (req: FastifyRequest, reply: FastifyReply, v: { email?: string; next: string; error?: string; totp?: boolean }) =>
    view(req, reply, 'Connexion', (
      <>
        <form className="ol-member" method="post" action={LOGIN_PATH}>
          {v.error && <Note error>{v.error}</Note>}
          <input type="hidden" name="suite" value={v.next} />
          <Field label="Courriel" name="email" type="email" autoComplete="username" value={v.email} />
          <Field label="Mot de passe" name="password" type="password" autoComplete="current-password" />
          {v.totp && <Field label="Code de vérification" name="code" autoComplete="one-time-code" />}
          <Submit>Se connecter</Submit>
        </form>
        {canMail() && <p><a href="/espace-membre/mot-de-passe">Mot de passe oublié</a></p>}
        {(await canRegister()) && <p><a href="/espace-membre/inscription">Créer un compte</a></p>}
      </>
    ));

  app.get<{ Querystring: { suite?: string } }>(LOGIN_PATH, async (req, reply) => loginView(req, reply, { next: safePath(req.query.suite, '/espace-membre') }));
  app.post(LOGIN_PATH, limit(10), async (req, reply) => {
    const b = body(req);
    const email = str(b.email).trim().toLowerCase().slice(0, 200);
    const next = safePath(b.suite, '/espace-membre');
    try {
      const user = await authenticate(email, str(b.password).slice(0, 200), str(b.code).slice(0, 40));
      await openSession(store, reply, user._id);
      return reply.redirect(next, 303);
    } catch (e) {
      if (!(e instanceof HttpError)) throw e;
      reply.code(e.statusCode);
      return loginView(req, reply, { email, next, error: e.message, totp: Boolean((e.details as { totp?: boolean } | undefined)?.totp) });
    }
  });

  /* ---------- Inscription ---------- */
  const assertOpen = async () => {
    if (!(await canRegister())) throw new HttpError(404, "Les inscriptions ne sont pas ouvertes");
  };
  const registerForm = (req: FastifyRequest, reply: FastifyReply, error?: string) =>
    view(req, reply, 'Créer un compte', (
      <form className="ol-member" method="post" action="/espace-membre/inscription">
        {error && <Note error>{error}</Note>}
        <p>{canMail() ? 'Vous recevrez un courriel pour confirmer votre adresse et choisir un mot de passe. Un administrateur devra ensuite approuver votre compte.' : 'Un administrateur devra approuver votre compte avant votre première connexion.'}</p>
        <div className="ol-hp" aria-hidden="true"><label>Ne pas remplir <input type="text" name="_site_web" tabIndex={-1} autoComplete="off" /></label></div>
        <Field label="Nom" name="name" autoComplete="name" />
        <Field label="Courriel" name="email" type="email" autoComplete="email" />
        {!canMail() && (
          <>
            <Field label="Mot de passe" name="password" type="password" autoComplete="new-password" help="Au moins 10 caractères." />
            <Field label="Répéter le mot de passe" name="again" type="password" autoComplete="new-password" />
          </>
        )}
        <Submit>Créer mon compte</Submit>
      </form>
    ));
  const checkMailView = (req: FastifyRequest, reply: FastifyReply) =>
    view(req, reply, 'Consultez vos courriels', <p>Si l'adresse le permet, un message vient d'y être envoyé. Le lien qu'il contient est valable {TOKEN_HOURS} heures.</p>);

  const newMember = (name: string, email: string, passwordHash: string): UserDoc => ({ _id: newId(), name, email, role: 'membre', passwordHash, createdAt: new Date().toISOString(), lastLoginAt: null });
  const assertRoom = async (status: 'unconfirmed' | 'pending') => {
    if ((await store.users.countDocuments({ status })) >= MAX_UNCONFIRMED) throw new HttpError(429, 'Trop de demandes en attente. Réessayez plus tard.');
  };

  /** Sans courriel : le mot de passe est choisi tout de suite, et l'approbation reste le seul contrôle. */
  const registerDirect = async (req: FastifyRequest, reply: FastifyReply, name: string, email: string) => {
    const b = body(req);
    const password = zPassword.safeParse(b.password);
    const error = !password.success ? password.error.issues[0].message : b.password !== b.again ? 'Les deux mots de passe diffèrent.' : '';
    if (error) {
      reply.code(400);
      return registerForm(req, reply, error);
    }
    // Calculé même pour une adresse connue : la durée de la réponse ne doit pas la révéler.
    const passwordHash = await hashPassword(password.data!);
    await lock(async () => {
      if (await store.users.findOne({ email })) return;
      await assertRoom('pending');
      await store.users.insertOne({ ...newMember(name, email, passwordHash), status: 'pending' });
    });
    return view(req, reply, 'Demande enregistrée', <p>Un administrateur doit maintenant approuver votre compte. Vous pourrez ensuite <a href={LOGIN_PATH}>vous connecter</a>.</p>);
  };

  app.get('/espace-membre/inscription', async (req, reply) => {
    await assertOpen();
    return registerForm(req, reply);
  });
  app.post('/espace-membre/inscription', limit(5), async (req, reply) => {
    await assertOpen();
    const b = body(req);
    if (b._site_web) return checkMailView(req, reply);
    const parsed = z.object({ name: zName, email: zEmail }).safeParse(b);
    if (!parsed.success) {
      reply.code(400);
      return registerForm(req, reply, parsed.error.issues[0].message);
    }
    const { name, email } = parsed.data;
    if (!canMail()) return registerDirect(req, reply, name, email);
    await lock(async () => {
      await store.users.deleteMany({ status: 'unconfirmed', 'token.expiresAt': { $lt: new Date().toISOString() } });
      const known = await store.users.findOne({ email });
      if (known && known.status !== 'unconfirmed') {
        return send(req, email, 'Vous avez déjà un compte', `Une inscription a été demandée avec votre adresse, qui a déjà un compte.\n\nConnexion : ${env.publicUrl}${LOGIN_PATH}\n`);
      }
      const { token, stored } = newToken();
      if (known) await store.users.updateOne({ _id: known._id }, { $set: { name, token: stored } });
      else {
        await assertRoom('unconfirmed');
        await store.users.insertOne({ ...newMember(name, email, await hashPassword(randomBytes(32).toString('hex'))), status: 'unconfirmed', token: stored });
      }
      send(req, email, 'Confirmez votre adresse', `Pour confirmer votre adresse et choisir votre mot de passe :\n${passwordLink(token)}\n\nCe lien est valable ${TOKEN_HOURS} heures. Si vous n'avez rien demandé, ignorez ce message.\n`);
    });
    return checkMailView(req, reply);
  });

  /* ---------- Mot de passe oublié ---------- */
  app.get('/espace-membre/mot-de-passe', async (req, reply) => {
    assertMail();
    return view(req, reply, 'Mot de passe oublié', (
      <form className="ol-member" method="post" action="/espace-membre/mot-de-passe">
        <Field label="Courriel" name="email" type="email" autoComplete="email" />
        <Submit>Recevoir un lien</Submit>
      </form>
    ));
  });
  app.post('/espace-membre/mot-de-passe', limit(5), async (req, reply) => {
    assertMail();
    const email = str(body(req).email).trim().toLowerCase();
    const user = await store.users.findOne({ email });
    // Les comptes d'administration ne se réinitialisent pas par courriel.
    if (user && user.role === 'membre' && user.status !== 'unconfirmed') {
      const { token, stored } = newToken();
      await store.users.updateOne({ _id: user._id }, { $set: { token: stored } });
      send(req, user.email, 'Nouveau mot de passe', `Pour choisir un nouveau mot de passe :\n${passwordLink(token)}\n\nCe lien est valable ${TOKEN_HOURS} heures. Si vous n'avez rien demandé, ignorez ce message.\n`);
    }
    return checkMailView(req, reply);
  });

  /* ---------- Lien reçu par courriel ---------- */
  const expired = (req: FastifyRequest, reply: FastifyReply) => {
    reply.code(410);
    return view(req, reply, 'Lien expiré', <p>Ce lien n'est plus valable. <a href="/espace-membre/mot-de-passe">En demander un autre</a> ou <a href="/espace-membre/inscription">recommencer l'inscription</a>.</p>);
  };
  // Le mot de passe est choisi ici, et non à l'inscription : inscrire l'adresse d'autrui ne donne aucun accès.
  const passwordForm = (req: FastifyRequest, reply: FastifyReply, token: string, error?: string) =>
    view(req, reply, 'Choisir un mot de passe', (
      <form className="ol-member" method="post" action="/espace-membre/confirmer">
        {error && <Note error>{error}</Note>}
        <input type="hidden" name="jeton" value={token} />
        <Field label="Mot de passe" name="password" type="password" autoComplete="new-password" help="Au moins 10 caractères." />
        <Field label="Répéter le mot de passe" name="again" type="password" autoComplete="new-password" />
        <Submit>Enregistrer</Submit>
      </form>
    ));

  app.get<{ Querystring: { jeton?: string } }>('/espace-membre/confirmer', async (req, reply) => {
    const token = str(req.query.jeton);
    reply.header('referrer-policy', 'no-referrer');
    return (await byToken(token)) ? passwordForm(req, reply, token) : expired(req, reply);
  });
  app.post('/espace-membre/confirmer', limit(10), async (req, reply) => {
    const b = body(req);
    const token = str(b.jeton);
    if (!(await byToken(token))) return expired(req, reply);
    const password = zPassword.safeParse(b.password);
    const error = !password.success ? password.error.issues[0].message : b.password !== b.again ? 'Les deux mots de passe diffèrent.' : '';
    if (error) {
      reply.code(400);
      return passwordForm(req, reply, token, error);
    }
    const passwordHash = await hashPassword(password.data!);
    const before = await lock(async () => {
      const user = await byToken(token);
      if (!user) return null;
      await store.users.updateOne({ _id: user._id }, { $set: { passwordHash, token: null, ...(user.status === 'unconfirmed' ? { status: 'pending' as const } : {}) } });
      await store.sessions.deleteMany({ userId: user._id });
      return user;
    });
    if (!before) return expired(req, reply);
    if (before.status !== 'unconfirmed') return view(req, reply, 'Mot de passe enregistré', <p><a href={LOGIN_PATH}>Se connecter</a></p>);
    if (canMail())
      for (const admin of await store.users.find({ role: 'admin' }).toArray())
        send(req, admin.email, 'Compte à approuver', `${before.name} (${before.email}) a confirmé son adresse et attend votre approbation :\n${env.publicUrl}/admin/utilisateurs\n`);
    return view(req, reply, 'Adresse confirmée', <p>Un administrateur doit maintenant approuver votre compte. Vous recevrez un courriel quand ce sera fait.</p>);
  });
}
