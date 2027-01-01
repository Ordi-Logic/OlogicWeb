// Commentaires sous un article, et leur réception. Sans JavaScript pour une personne connectée;
// un visiteur en a besoin pour la vérification anti-robot.
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { formatDate, localHref, type RenderContext } from '@ologic/blocks';
import { createT, prefixed, secondLang, zEmail, type Comment, type Post, type Settings } from '@ologic/shared';
import { z } from 'zod';
import { LOGIN_PATH } from '../auth/members';
import { sessionUser } from '../auth/plugin';
import { checkCaptcha, newChallenge } from '../captcha';
import { addComment } from '../comments';
import { HttpError } from '../errors';
import { pageLang, translateIssue } from '../i18n';
import type { Store } from '../store';
import { getSettings } from './context';
import { onlinePosts } from './visibility';

const zText = z.string().trim().min(1, 'Commentaire requis').max(3000, 'Commentaire trop long');
const zVisitor = z.object({ name: z.string().trim().min(1, 'Nom requis').max(100), email: zEmail, text: zText });

export function CommentsSection({ comments, post, access, viewer, ctx }: { comments: Comment[]; post: Post; access: Settings['comments']; viewer: { name: string } | null; ctx: RenderContext }) {
  const t = createT(ctx.lang);
  const path = `/articles/${post.slug}`;
  const action = localHref(ctx, `${path}/commentaires`);
  const sent = ctx.formSent === 'commentaires';
  const failed = ctx.formError === 'commentaires';
  const text = (
    <div className="ol-field"><label htmlFor="c-text">{t('Commentaire')}</label><textarea id="c-text" name="text" rows={5} maxLength={3000} required /></div>
  );
  const status = (
    <p className="ol-form-status" role="status" data-state={sent ? 'ok' : failed ? 'error' : undefined}>
      {sent ? t('Merci! Votre commentaire paraîtra après approbation.') : failed ? t('Votre commentaire n’a pas été envoyé. Réessayez.') : ''}
    </p>
  );
  const button = <button type="submit" className="ol-button ol-button-solid">{t('Envoyer')}</button>;
  return (
    <section className="ol-comments" id="commentaires">
      <h2>{t('Commentaires')}</h2>
      {comments.length > 0 && (
        <ol>
          {comments.map((c) => (
            <li key={c._id}>
              <strong>{c.name}</strong><time dateTime={c.createdAt}>{formatDate(c.createdAt, ctx.language)}</time>
              <p className="ol-comment-text">{c.text}</p>
            </li>
          ))}
        </ol>
      )}
      {post.commentsClosed ? <p>{t('Les commentaires sont fermés.')}</p>
        : viewer ? (
          <form className="ol-member" method="post" action={action}>
            {text}
            {status}
            {button}
          </form>
        ) : access === 'members' ? <p><a href={`${localHref(ctx, LOGIN_PATH)}?suite=${encodeURIComponent(localHref(ctx, path))}`}>{t('Connectez-vous pour commenter.')}</a></p>
          : (
            <form className="ol-form" method="post" action={action} data-captcha={`${action}/captcha`}>
              <div className="ol-hp" aria-hidden="true"><label>{t('Ne pas remplir')} <input type="text" name="_site_web" tabIndex={-1} autoComplete="off" /></label></div>
              <div className="ol-field ol-field-half"><label htmlFor="c-name">{t('Nom')}</label><input id="c-name" name="name" autoComplete="name" maxLength={100} required /></div>
              <div className="ol-field ol-field-half"><label htmlFor="c-email">{t('Courriel')}</label><input id="c-email" name="email" type="email" autoComplete="email" required /><small>{t('Il ne sera pas affiché.')}</small></div>
              {text}
              <p className="ol-field ol-nojs">{t('Ce formulaire nécessite JavaScript.')}</p>
              {status}
              {button}
            </form>
          )}
    </section>
  );
}

export function registerCommentPages(app: FastifyInstance, { store, missing }: { store: Store; missing: (req: FastifyRequest, reply: FastifyReply) => unknown }) {
  const limit = (max: number) => ({ config: { rateLimit: { max, timeWindow: '1 minute' } }, bodyLimit: 32 * 1024 });
  type BySlug = { Params: { slug: string } };

  /** L'article en ligne, dans la langue de l'adresse, s'il accepte encore des commentaires. */
  async function open(req: FastifyRequest<BySlug>) {
    const settings = await getSettings(store);
    const lang = req.raw.olLang && req.raw.olLang === secondLang(settings) ? req.raw.olLang : null;
    const post = await store.posts.findOne({ ...onlinePosts(settings), slug: req.params.slug, lang });
    if (!post) return null;
    if (settings.comments === 'off' || post.commentsClosed) throw new HttpError(403, 'Les commentaires sont fermés.');
    return { post, access: settings.comments };
  }

  app.get<BySlug>('/articles/:slug/commentaires/captcha', limit(30), async (req, reply) => {
    const found = await open(req);
    if (!found) return missing(req, reply);
    reply.header('cache-control', 'no-store');
    return newChallenge(store, found.post._id);
  });

  app.post<BySlug>('/articles/:slug/commentaires', limit(5), async (req, reply) => {
    const found = await open(req);
    if (!found) return missing(req, reply);
    const { post, access } = found;
    const [user, lang] = await Promise.all([sessionUser(store, req), pageLang(store, req)]);
    const t = createT(lang);
    const body = (req.body ?? {}) as Record<string, unknown>;
    // Les fins de ligne d'un formulaire comptent pour un seul caractère, comme à la saisie.
    if (typeof body.text === 'string') body.text = body.text.replace(/\r\n/g, '\n');
    const wantsJson = Boolean(req.headers.accept?.includes('application/json'));
    const page = prefixed(req.raw.olLang ? `/${req.raw.olLang}` : '', `/articles/${post.slug}`);
    const back = (key: 'envoye' | 'erreur') => reply.redirect(`${page}?${key}=commentaires#commentaires`, 303);
    const done = () => (wantsJson ? { message: t('Merci! Votre commentaire paraîtra après approbation.') } : back('envoye'));
    const refuse = (code: number, message: string) => (wantsJson ? reply.code(code).send({ error: message }) : back('erreur'));

    if (!user && access === 'members') return refuse(401, t('Connectez-vous pour commenter.'));
    // Champ piège rempli : on répond comme si tout allait bien, sans rien enregistrer.
    if (!user && body._site_web) return done();
    const parsed = user ? zText.safeParse(body.text ?? '') : zVisitor.safeParse(body);
    if (!parsed.success) return refuse(400, translateIssue(lang, parsed.error.issues[0].message));
    if (!user && !(await checkCaptcha(store, post._id, body._captcha))) return refuse(400, t('La vérification anti-robot a échoué. Réessayez.'));
    const author = user ? { name: user.name, email: user.email, userId: user._id, text: parsed.data as string } : (parsed.data as z.output<typeof zVisitor>);
    await addComment(store, { postId: post._id, ...author });
    return done();
  });
}
