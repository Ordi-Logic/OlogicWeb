// Page publique d'une activité : détails, inscription et annulation. Sans JavaScript pour un membre connecté;
// un visiteur en a besoin pour la vérification anti-robot.
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { toDataURL } from 'qrcode';
import type { ReactNode } from 'react';
import { z } from 'zod';
import { AddToCalendar, ANSWER_PREFIX, formatDate, formatTimes, mapLinks, SignupDetails } from '@ologic/blocks';
import { createT, dayIn, groupLimit, localActivity, prefixed, secondLang, signupOpen, validateSubmission, zEmail, zPhone, type FieldValues, type FormField, type RegistrationStatus, type T } from '@ologic/shared';
import type { Activities } from '../activities';
import { LOGIN_PATH, type SendView } from '../auth/members';
import { sessionUser } from '../auth/plugin';
import { checkCaptcha, newChallenge } from '../captcha';
import type { Env } from '../env';
import { HttpError, notFound } from '../errors';
import type { Locate } from '../geocode';
import { pageLang, translateIssue } from '../i18n';
import type { Store } from '../store';
import { getSettings } from './context';

const zName = z.string().trim().min(1, 'Nom requis').max(200);
const zVisitor = z.object({ name: zName, email: zEmail });
/** Demandé à tous, membres compris. */
const zDetails = (max: number) =>
  z.object({
    phone: zPhone.default(''),
    note: z.string().trim().max(1000, 'Note trop longue').default(''),
    persons: z.coerce.number('Nombre de personnes invalide').int('Nombre de personnes invalide').min(1, 'Nombre de personnes invalide').max(max, 'Nombre de personnes invalide').default(1),
  });

/** Réponses aux champs ajoutés de l'activité, ou le premier message d'erreur. */
function readAnswers(fields: FormField[], body: Record<string, unknown>, lang: Parameters<typeof translateIssue>[0]): { values: FieldValues; error?: string } {
  const { values, errors } = validateSubmission({ fields }, Object.fromEntries(fields.map((f) => [f.name, body[ANSWER_PREFIX + f.name]])));
  const failed = fields.find((f) => errors[f.name]);
  return { values, error: failed && `${failed.label} : ${translateIssue(lang, errors[failed.name])}` };
}

export function registerSignup(app: FastifyInstance, { store, env, activities, view, locate }: { store: Store; env: Env; activities: Activities; view: SendView; locate: Locate }) {
  const limit = (max: number) => ({ config: { rateLimit: { max, timeWindow: '1 minute' } }, bodyLimit: 64 * 1024 });
  const at = (req: FastifyRequest, path: string) => prefixed(req.raw.olLang ? `/${req.raw.olLang}` : '', path);
  const str = (v: unknown) => (typeof v === 'string' ? v : '');
  const body = (req: FastifyRequest) => (req.body ?? {}) as Record<string, unknown>;
  const wantsJson = (req: FastifyRequest) => Boolean(req.headers.accept?.includes('application/json'));

  async function load(req: FastifyRequest, id: string) {
    const [found, settings, lang] = await Promise.all([store.activities.findOne({ _id: id }), getSettings(store), pageLang(store, req)]);
    if (!found) throw notFound('Activité');
    const second = req.raw.olLang && req.raw.olLang === secondLang(settings) ? req.raw.olLang : null;
    const today = dayIn(settings.timeZone);
    // Sans le Pro : une personne par inscription et aucune question ajoutée. Les réglages sont gardés.
    const shown = activities.pro() ? found : { ...found, fields: [], maxPersons: 1 };
    return { activity: localActivity(shown, second), original: shown, lang, t: createT(lang), today, language: second ?? settings.language };
  }
  type Loaded = Awaited<ReturnType<typeof load>>;

  const statusText = ({ t }: Loaded, status: RegistrationStatus) => (status === 'confirmed' ? t('Vous êtes inscrit à cette activité.') : t('Vous êtes sur la liste d’attente.'));

  /** Code d'entrée d'une place confirmée. Il ouvre l'écran des présences, qui exige une connexion : il ne donne aucun droit. */
  async function entryCode(req: FastifyRequest, t: T, registration: { _id: string; activityId: string; status: RegistrationStatus }) {
    if (!activities.pro() || registration.status !== 'confirmed') return null;
    const target = `${env.publicUrl || `${req.protocol}://${req.host}`}/admin/presences/${registration.activityId}?inscription=${registration._id}`;
    return (
      <figure>
        <img src={await toDataURL(target, { margin: 2, width: 240 })} width="240" height="240" alt={t('Code QR d’entrée')} />
        <figcaption>{t('Présentez ce code à l’entrée.')}</figcaption>
      </figure>
    );
  }

  async function show(req: FastifyRequest, reply: FastifyReply, loaded: Loaded, note?: { text: string; error?: boolean }) {
    const { activity: a, original, t, today, language, lang } = loaded;
    const user = await sessionUser(store, req);
    const mine = user ? await activities.of(a._id, user) : null;
    const [taken, full] = await Promise.all([activities.confirmed(a._id), activities.isFull(original)]);
    const open = signupOpen(a, today);
    const over = (a.endDate || a.date) < today;
    const submit = full ? t('Rejoindre la liste d’attente') : t('S’inscrire');
    const action = at(req, `/activite/${a._id}`);
    const cancelled = original.google?.removed;
    const code = mine ? await entryCode(req, t, mine) : null;
    let form: ReactNode;
    if (mine) {
      form = (
        <>
          <p className="ol-form-status" role="status" data-state="ok">{statusText(loaded, mine.status)}</p>
          {(mine.persons ?? 1) > 1 && <p>{t('Nombre de personnes : {n}', { n: mine.persons! })}</p>}
          {!over && !cancelled && code}
          {!over && <form className="ol-member" method="post" action={`${action}/annuler`}><button type="submit" className="ol-button ol-button-outline">{t('Annuler mon inscription')}</button></form>}
        </>
      );
    } else if (cancelled) form = null;
    // Sans inscription, rien à annoncer : le message est réservé au dernier jour passé.
    else if (!open) form = a.open ? <p>{t('Les inscriptions sont fermées.')}</p> : null;
    else if (user)
      form = (
        <form className="ol-member" method="post" action={action}>
          <SignupDetails t={t} max={groupLimit(original)} capacity={original.capacity} fields={a.fields ?? []} name={user.name} phone={user.phone} />
          <button type="submit" className="ol-button ol-button-solid">{submit}</button>
        </form>
      );
    else if (a.access === 'members') form = <p><a href={`${at(req, LOGIN_PATH)}?suite=${encodeURIComponent(action)}`}>{t('Connectez-vous pour vous inscrire.')}</a></p>;
    else
      form = (
        <form className="ol-form" method="post" action={action} data-captcha={`${action}/captcha`}>
          <div className="ol-hp" aria-hidden="true"><label>{t('Ne pas remplir')} <input type="text" name="_site_web" tabIndex={-1} autoComplete="off" /></label></div>
          <div className="ol-field"><label htmlFor="a-name">{t('Nom')}</label><input id="a-name" name="name" autoComplete="name" maxLength={200} required /></div>
          <div className="ol-field"><label htmlFor="a-email">{t('Courriel')}</label><input id="a-email" name="email" type="email" autoComplete="email" required /></div>
          <SignupDetails t={t} max={groupLimit(original)} capacity={original.capacity} fields={a.fields ?? []} />
          <p className="ol-field ol-nojs">{t('Ce formulaire nécessite JavaScript.')}</p>
          <p className="ol-form-status" role="status"></p>
          <button type="submit" className="ol-button ol-button-solid">{submit}</button>
        </form>
      );
    const ends = a.endDate && a.endDate !== a.date ? a.endDate : '';
    const time = formatTimes(a.time, a.endTime, language);
    const event = { title: a.title, date: a.date, endDate: ends, time: a.time, endTime: a.endTime, place: a.place, description: a.description, href: '' };
    const signup = note || form;
    // Le texte non traduit : la position ne dépend pas de la langue.
    const position = over || cancelled ? null : await locate(original.place);
    const map = position && mapLinks(position, 16);
    return view(req, reply, a.title, (
      <div className="ol-fiche">
        {a.category && <p className="ol-events-category">{a.category}</p>}
        <div className="ol-fiche-grid">
          {/* Avant la description dans la page : les renseignements viennent en premier sur un écran étroit. */}
          <aside className="ol-fiche-facts">
            <dl>
              <div>
                <dt>{t('Date')}</dt>
                <dd><time dateTime={a.date}>{formatDate(a.date, language)}</time>{ends && <> – <time dateTime={ends}>{formatDate(ends, language)}</time></>}</dd>
              </div>
              {time && <div><dt>{t('Heure')}</dt><dd>{time}</dd></div>}
              {a.place && <div><dt>{t('Lieu')}</dt><dd>{a.place}</dd></div>}
              {a.open && a.capacity > 0 && !over && !cancelled && <div><dt>{t('Places disponibles')}</dt><dd>{full ? t('Complet') : a.capacity - taken}</dd></div>}
              {a.deadline && open && <div><dt>{t('Inscription jusqu’au')}</dt><dd>{formatDate(a.deadline, language)}</dd></div>}
            </dl>
            {!over && !cancelled && <AddToCalendar e={event} ctx={{ lang, today }} uid={`${a._id}-${a.date}`} />}
          </aside>
          {(cancelled || over || a.description || signup) && (
            <div className="ol-fiche-body">
              {cancelled && <p className="ol-form-status" role="status" data-state="error">{t('Cette activité est annulée.')}</p>}
              {over && !cancelled && <p className="ol-activity-ended">{t('Activité terminée')}</p>}
              {a.description && <section><h2>{t('Description')}</h2><p className="ol-events-text">{a.description}</p></section>}
              {signup && (
                <section>
                  <h2>{t('Inscription')}</h2>
                  {note && <p className="ol-form-status" role={note.error ? 'alert' : 'status'} data-state={note.error ? 'error' : 'ok'}>{note.text}</p>}
                  {form}
                </section>
              )}
            </div>
          )}
        </div>
        {map && (
          <section className="ol-map ol-fiche-map">
            <h2>{t('Emplacement')}</h2>
            <div className="ol-map-frame">
              <a className="ol-map-show" href={map.page} data-embed={map.embed} data-title={`${t('Emplacement')} : ${a.place}`}>
                <span className="ol-map-button">{t('Afficher la carte')}</span>
                <small>{t('Fournie par OpenStreetMap')}</small>
              </a>
            </div>
            <p><a href={map.directions}>{t('Itinéraire')}</a></p>
          </section>
        )}
      </div>
    ));
  }

  type ById = { Params: { id: string } };

  app.get<ById>('/activite/:id', async (req, reply) => show(req, reply, await load(req, req.params.id)));

  app.get<ById>('/activite/:id/captcha', limit(30), async (req, reply) => {
    const { original } = await load(req, req.params.id);
    reply.header('cache-control', 'no-store');
    return newChallenge(store, original._id);
  });

  app.post<ById>('/activite/:id', limit(8), async (req, reply) => {
    const loaded = await load(req, req.params.id);
    const { activity, original, lang, t, today } = loaded;
    const user = await sessionUser(store, req);
    const done = (status: RegistrationStatus) => {
      const message = status === 'confirmed' ? t('Inscription enregistrée.') : t('Vous êtes sur la liste d’attente.');
      return wantsJson(req) ? { message } : show(req, reply, loaded, { text: message });
    };
    const refuse = (code: number, message: string) => {
      reply.code(code);
      return wantsJson(req) ? { error: message } : show(req, reply, loaded, { text: message, error: true });
    };
    if (!signupOpen(original, today)) return refuse(409, t('Les inscriptions sont fermées.'));
    const b = body(req);
    if (user) {
      if (!(await activities.of(original._id, user))) {
        // Le nom du compte est proposé; un membre peut en inscrire un autre.
        const details = zDetails(groupLimit(original)).extend({ name: zName.default(user.name) }).safeParse(b);
        if (!details.success) return refuse(400, translateIssue(lang, details.error.issues[0].message));
        const answers = readAnswers(activity.fields ?? [], b, lang);
        if (answers.error) return refuse(400, answers.error);
        await activities.register(original, { ...details.data, answers: answers.values, email: user.email, userId: user._id }, lang);
      }
      // Depuis le bloc Activité, on revient à sa page; seul un chemin du site est suivi.
      const from = str(b._page);
      return reply.redirect(/^\/(?![/\\])[^\s\\]*$/.test(from) ? `${from.split(/[?#]/)[0]}#activite-${original._id}` : `/activite/${original._id}`, 303);
    }
    if (original.access === 'members') throw new HttpError(401, 'Connectez-vous pour vous inscrire à cette activité');
    // Champ piège rempli : on répond comme si tout allait bien, sans rien enregistrer.
    if (b._site_web) return done('confirmed');
    const parsed = zVisitor.extend(zDetails(groupLimit(original)).shape).safeParse(b);
    if (!parsed.success) return refuse(400, translateIssue(lang, parsed.error.issues[0].message));
    const answers = readAnswers(activity.fields ?? [], b, lang);
    if (answers.error) return refuse(400, answers.error);
    if (!(await checkCaptcha(store, original._id, b._captcha))) return refuse(400, t('La vérification anti-robot a échoué. Réessayez.'));
    return done(await activities.register(original, { ...parsed.data, answers: answers.values }, lang));
  });

  app.post<ById>('/activite/:id/annuler', limit(10), async (req, reply) => {
    const user = await sessionUser(store, req);
    const { original, today } = await load(req, req.params.id);
    const mine = user && (await activities.of(original._id, user));
    if (mine && (original.endDate || original.date) >= today) await activities.cancel(mine._id);
    return reply.redirect(`/activite/${original._id}`, 303);
  });

  /* ---------- Code d'entrée, par le lien reçu par courriel ---------- */
  app.get<{ Querystring: { jeton?: string } }>('/activite/billet', async (req, reply) => {
    const found = await activities.byToken(str(req.query.jeton));
    if (!found) return gone(req, reply);
    const loaded = await load(req, found.activityId);
    const { activity: a, t, language } = loaded;
    return view(req, reply, a.title, (
      <>
        <p>
          <time dateTime={a.date}>{formatDate(a.date, language)}</time>
          {[formatTimes(a.time, a.endTime, language), a.place].filter(Boolean).map((v) => ` · ${v}`)}
        </p>
        <p><strong>{found.name}</strong>{(found.persons ?? 1) > 1 && ` · ${t('Nombre de personnes : {n}', { n: found.persons! })}`}</p>
        <p>{statusText(loaded, found.status)}</p>
        {await entryCode(req, t, found)}
      </>
    ));
  });

  /* ---------- Lien d'annulation reçu par courriel ---------- */
  const gone = async (req: FastifyRequest, reply: FastifyReply) => {
    reply.code(410);
    const t = createT(await pageLang(store, req));
    return view(req, reply, t('Lien expiré'), <p>{t('Ce lien n’est plus valable : l’inscription a déjà été annulée ou remplacée.')}</p>);
  };

  // La page demande confirmation : les logiciels de courriel visitent les liens d'eux-mêmes.
  app.get<{ Querystring: { jeton?: string } }>('/activite/annuler', async (req, reply) => {
    reply.header('referrer-policy', 'no-referrer');
    const token = str(req.query.jeton);
    const found = await activities.byToken(token);
    if (!found) return gone(req, reply);
    const { activity, t } = await load(req, found.activityId);
    return view(req, reply, t('Annuler l’inscription'), (
      <form className="ol-member" method="post" action={at(req, '/activite/annuler')}>
        <p>{t('Annuler votre inscription à « {title} »?', { title: activity.title })}</p>
        <input type="hidden" name="jeton" value={token} />
        <button type="submit" className="ol-button ol-button-solid">{t('Annuler mon inscription')}</button>
      </form>
    ));
  });
  app.post('/activite/annuler', limit(10), async (req, reply) => {
    const found = await activities.byToken(str(body(req).jeton));
    if (!found || !(await activities.cancel(found._id))) return gone(req, reply);
    const t = createT(await pageLang(store, req));
    return view(req, reply, t('Inscription annulée'), <p>{t('Votre inscription a été annulée.')}</p>);
  });
}
