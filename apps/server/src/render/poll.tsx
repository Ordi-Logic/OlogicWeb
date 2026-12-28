// Page d'un sondage et réception des votes. Sans JavaScript pour un membre connecté;
// un visiteur en a besoin pour la vérification anti-robot.
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { PollView, type RenderContext } from '@ologic/blocks';
import { createT, dayIn, localPoll, pollOpen, prefixed, secondLang, validateSubmission, type Poll } from '@ologic/shared';
import { sessionUser } from '../auth/plugin';
import type { SendView } from '../auth/members';
import { checkCaptcha, newChallenge } from '../captcha';
import { notFound } from '../errors';
import { pageLang, translateIssue } from '../i18n';
import { voteCookie, type Polls, type Voter } from '../polls';
import type { Store } from '../store';
import { getSettings } from './context';

export const voterOf = async (store: Store, req: FastifyRequest): Promise<Voter> => ({ userId: (await sessionUser(store, req))?._id, cookie: (id) => req.cookies[voteCookie(id)] });

interface Options {
  store: Store;
  polls: Polls;
  view: SendView;
  /** Contexte d'affichage de la page du sondage. */
  context: (req: FastifyRequest, poll: Poll) => Promise<RenderContext>;
  /** Vrai si le sondage ne s'adresse qu'aux membres, par son réglage ou par les pages qui l'affichent. */
  membersOnly: (poll: Poll) => Promise<boolean>;
}

export function registerPollPages(app: FastifyInstance, { store, polls, view, context, membersOnly }: Options) {
  const limit = (max: number) => ({ config: { rateLimit: { max, timeWindow: '1 minute' } }, bodyLimit: 64 * 1024 });
  type ById = { Params: { id: string } };

  async function load(id: string) {
    const poll = await store.polls.findOne({ _id: id });
    if (!poll) throw notFound('Sondage');
    return poll;
  }

  async function show(req: FastifyRequest, reply: FastifyReply, found: Poll) {
    const ctx = await context(req, found);
    const settings = await getSettings(store);
    const poll = localPoll(found, req.raw.olLang && req.raw.olLang === secondLang(settings) ? req.raw.olLang : null);
    return view(req, reply, poll.name, (
      <div className="ol-poll" id={`sondage-${poll._id}`}>
        {poll.description && <p>{poll.description}</p>}
        {/* L'accès vient du contexte : un sondage publié pour les membres seulement l'est aussi ici. */}
        <PollView poll={{ ...poll, access: ctx.polls?.find((p) => p._id === poll._id)?.access ?? poll.access }} ctx={ctx} blockId="s" />
      </div>
    ));
  }

  app.get<ById>('/sondages/:id', async (req, reply) => show(req, reply, await load(req.params.id)));

  app.get<ById>('/sondages/:id/captcha', limit(30), async (req, reply) => {
    const poll = await load(req.params.id);
    reply.header('cache-control', 'no-store');
    return newChallenge(store, poll._id);
  });

  app.post<ById>('/sondages/:id', limit(8), async (req, reply) => {
    const poll = await load(req.params.id);
    const [voter, lang, settings] = await Promise.all([voterOf(store, req), pageLang(store, req), getSettings(store)]);
    const t = createT(lang);
    const body = (req.body ?? {}) as Record<string, unknown>;
    const wantsJson = Boolean(req.headers.accept?.includes('application/json'));
    const raw = typeof body._page === 'string' ? body._page : '';
    const page = /^\/(?![/\\])[^\s\\]*$/.test(raw) ? raw.split(/[?#]/)[0] : prefixed(req.raw.olLang ? `/${req.raw.olLang}` : '', `/sondages/${poll._id}`);
    const back = (key: 'envoye' | 'erreur') => reply.redirect(`${page}?${key}=${poll._id}#sondage-${poll._id}`, 303);
    const done = () => (wantsJson ? { message: t("Merci d'avoir voté."), reload: true } : back('envoye'));
    const refuse = (code: number, message: string) => {
      if (!wantsJson) return back('erreur');
      return reply.code(code).send({ error: message });
    };

    if (!pollOpen(poll, dayIn(settings.timeZone))) return refuse(409, t('Ce sondage est terminé.'));
    if (!voter.userId && (await membersOnly(poll))) return refuse(401, t('Connectez-vous pour voter.'));
    // Champ piège rempli : on répond comme si tout allait bien, sans rien enregistrer.
    if (!voter.userId && body._site_web) return done();
    const { values, errors } = validateSubmission(poll, body);
    const failed = poll.fields.find((f) => errors[f.name]);
    if (failed) return refuse(400, `${failed.label} : ${translateIssue(lang, errors[failed.name])}`);
    if (Object.values(values).every((v) => !v.toString())) return refuse(400, t('Répondez à au moins une question.'));
    if (!voter.userId && !(await checkCaptcha(store, poll._id, body._captcha))) return refuse(400, t('La vérification anti-robot a échoué. Réessayez.'));
    const id = await polls.vote(poll, values, voter);
    if (!id) return refuse(409, t('Vous avez déjà voté.'));
    if (!voter.userId) reply.setCookie(voteCookie(poll._id), id, { path: '/', httpOnly: true, sameSite: 'lax', secure: req.protocol === 'https', maxAge: 365 * 86400 });
    return done();
  });
}
