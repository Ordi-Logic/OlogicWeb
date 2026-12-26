import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { expandLayout, fillPost, type RenderContext } from '@ologic/blocks';
import { dayIn, newId, postPeriod, validateSubmission, type Page, type Post } from '@ologic/shared';
import { LOGIN_PATH, registerMembers, safePath, type SendView } from '../auth/members';
import { sessionUser } from '../auth/plugin';
import type { Authenticate } from '../auth/routes';
import type { DataService } from '../data/bindings';
import type { Store } from '../store';
import type { Env } from '../env';
import { HttpError, notFound } from '../errors';
import type { Images } from '../images';
import { submissionMail, type Mailer } from '../mail';
import { escapeHtml } from '../sanitize';
import { expandContent, getSettings, getTheme, getZones, siteContext, withLayouts } from './context';
import { MAX_QUERY, search } from '../search';
import { CategoryView, Message, PostView, renderDocument, SearchView } from './document';
import { isReservedForm, onlinePosts, publicContent, publicLayout } from './visibility';

export function registerPublic(app: FastifyInstance, store: Store, data: DataService, env: Env, mailer: Mailer, images: Images, authenticate: Authenticate) {
  const base = (req: FastifyRequest) => env.publicUrl || `${req.protocol}://${req.host}`;
  const html = (reply: FastifyReply, body: string) => reply.type('text/html; charset=utf-8').header('cache-control', reply.request.user ? 'private, no-cache' : 'no-cache').send(body);

  async function shell(req: FastifyRequest, draft?: Page) {
    const [settings, viewer] = await Promise.all([getSettings(store), sessionUser(store, req)]);
    const [theme, zones, ctx] = await Promise.all([getTheme(store, settings), getZones(store), siteContext(store, settings, 'public', viewer)]);
    const shown = <C extends Page['published']>(content: C) => (viewer ? expandContent(content, ctx) : publicContent(expandContent(content, ctx)));
    const q = req.query as Record<string, unknown>;
    const str = (v: unknown) => (typeof v === 'string' ? v : '');
    return {
      settings,
      theme,
      viewer,
      header: shown(draft?.kind === 'header' ? draft.draft : (zones.header?.published ?? null)),
      footer: shown(draft?.kind === 'footer' ? draft.draft : (zones.footer?.published ?? null)),
      ctx: { ...ctx, canRegister: settings.registration, path: req.url.split('?')[0], url: base(req) + req.url.split('?')[0], pageNumber: Math.max(1, Math.floor(Number(q.page)) || 1), formSent: str(q.envoye), formError: str(q.erreur) },
    };
  }

  /** Ajoute les dimensions des images citées, pour proposer des variantes adaptées à l'écran, et la taille des documents. */
  const withImages = async (ctx: RenderContext, ...shown: unknown[]): Promise<RenderContext> => ({ ...ctx, ...(await images.sizesIn([ctx.data, ctx.menus, ctx.posts.map((p) => p.cover), ...shown])) });

  async function sendPage(req: FastifyRequest, reply: FastifyReply, page: Page, preview = false) {
    const s = await shell(req, preview ? page : undefined);
    const full = page.kind !== 'page' ? null : preview ? page.draft : page.published!;
    if (!preview && full?.visibility === 'members' && !s.viewer) return reply.redirect(`${LOGIN_PATH}?suite=${encodeURIComponent(safePath(req.url, '/'))}`, 302);
    const expanded = expandContent(full, s.ctx);
    const content = s.viewer ? expanded : publicContent(expanded);
    const others = [s.header, s.footer].filter((c) => c !== null).map((c) => c.layout);
    const isHome = page._id === s.settings.homePageId;
    const address = base(req) + (isHome ? '/' : `/${page.slug}`);
    // En aperçu, les liens de partage visent la page publique et non l'adresse de l'aperçu.
    const shared = { ...s.ctx, url: page.kind === 'page' ? address : '', title: isHome ? s.settings.siteName : (content?.title ?? s.settings.siteName) };
    const linked = await withLayouts(shared, data, content?.layout ?? { sections: [] }, others, (id, message) => req.log.warn({ block: id, message }, 'Source de données indisponible'));
    const ctx = await withImages(linked, content, others, linked.posts);
    const seo = content?.seo;
    return html(reply, renderDocument({
      ...s,
      ctx,
      content,
      notice: preview ? 'Aperçu du brouillon : cette version n’est pas visible du public.' : undefined,
      head: {
        title: seo?.title || (isHome ? s.settings.siteName : (content?.title ?? 'Aperçu')),
        description: seo?.description || (isHome ? s.settings.description : ''),
        image: seo?.image,
        noindex: preview || seo?.noindex,
        canonical: preview ? undefined : address,
      },
    }));
  }

  async function send404(req: FastifyRequest, reply: FastifyReply) {
    const s = await shell(req);
    const others = [s.header, s.footer].filter((c) => c !== null).map((c) => c.layout);
    const ctx = await withImages(await withLayouts(s.ctx, data, { sections: [] }, others), others);
    reply.code(404);
    return html(reply, renderDocument({ ...s, ctx, content: null, head: { title: 'Page introuvable', noindex: true }, children: <Message title="Page introuvable" text="Cette adresse n’existe pas ou n’est plus publiée." /> }));
  }

  /** Pages de l'espace membre : l'habillage du site autour d'un contenu fourni. */
  const view: SendView = async (req, reply, title, children) => {
    const s = await shell(req);
    const others = [s.header, s.footer].filter((c) => c !== null).map((c) => c.layout);
    const ctx = await withImages(await withLayouts({ ...s.ctx, title, url: '' }, data, { sections: [] }, others), others);
    return reply.type('text/html; charset=utf-8').header('cache-control', 'no-store').send(renderDocument({ ...s, ctx, content: null, head: { title, noindex: true }, children: <article className="ol-post"><h1>{title}</h1>{children}</article> }));
  };
  registerMembers(app, { store, env, mailer, authenticate, view });

  app.get<{ Params: { id: string } }>('/api/pages/:id/preview', { config: { access: 'lecture' } }, async (req, reply) => {
    const page = await store.pages.findOne({ _id: req.params.id });
    if (!page) throw notFound('Page');
    return sendPage(req, reply, page, true);
  });

  app.get('/robots.txt', async (req, reply) => reply.type('text/plain').send(`User-agent: *\nDisallow: /admin\nDisallow: /api\nSitemap: ${base(req)}/sitemap.xml\n`));

  app.get('/sitemap.xml', async (req, reply) => {
    const [settings, pages, posts, categories] = await Promise.all([
      getSettings(store),
      store.pages.find({ kind: 'page', published: { $ne: null }, 'published.seo.noindex': { $ne: true }, 'published.visibility': { $ne: 'members' } }, { projection: { slug: 1 } }).toArray(),
      getSettings(store).then((s) => store.posts.find(onlinePosts(s), { projection: { slug: 1, categories: 1 } }).toArray()),
      store.categories.find().toArray(),
    ]);
    // Une catégorie sans article publié n'a rien à montrer aux moteurs de recherche.
    const used = new Set(posts.flatMap((p) => p.categories ?? []));
    const listed = categories.filter((c) => used.has(c._id) || categories.some((x) => x.parentId === c._id && used.has(x._id)));
    const urls = [...pages.map((p) => (p._id === settings.homePageId ? '/' : `/${p.slug}`)), ...posts.map((p) => `/articles/${p.slug}`), ...listed.map((c) => `/categories/${c.slug}`)];
    return reply.type('application/xml').send(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.map((u) => `<url><loc>${escapeHtml(base(req) + u)}</loc></url>`).join('')}</urlset>`);
  });

  async function sendPost(req: FastifyRequest, reply: FastifyReply, found: Post, preview = false) {
    const s = await shell(req);
    const post = fillPost(found, s.ctx.vars);
    const expanded = expandLayout(post.layout, s.ctx.blockTemplates, s.ctx.language);
    const layout = s.viewer ? expanded : publicLayout(expanded);
    const others = [s.header, s.footer].filter((c) => c !== null).map((c) => c.layout);
    const address = `${base(req)}/articles/${post.slug}`;
    const linked = await withLayouts({ ...s.ctx, title: post.title, url: address }, data, layout, others, (id, message) => req.log.warn({ block: id, message }, 'Source de données indisponible'));
    const ctx = await withImages(linked, layout, others, post.cover, post.html);
    return html(reply, renderDocument({
      ...s,
      ctx,
      content: null,
      // Les blocs sont stylés comme ceux d'une page.
      extra: [{ layout, css: '' }],
      notice: !preview ? undefined : post.status === 'published' && postPeriod(post, dayIn(s.settings.timeZone)) !== 'en-ligne' ? 'Aperçu : cet article n’est pas en ligne actuellement.' : 'Aperçu du brouillon : cette version n’est pas visible du public.',
      head: { title: post.title, description: post.excerpt, image: post.cover, type: 'article', noindex: preview, canonical: preview ? undefined : address },
      children: <PostView post={{ ...post, layout }} ctx={ctx} />,
    }));
  }

  app.get<{ Params: { slug: string } }>('/articles/:slug', async (req, reply) => {
    const found = await store.posts.findOne({ ...onlinePosts(await getSettings(store)), slug: req.params.slug });
    return found ? sendPost(req, reply, found) : send404(req, reply);
  });

  app.get<{ Params: { id: string } }>('/api/posts/:id/preview', { config: { access: 'lecture' } }, async (req, reply) => {
    const post = await store.posts.findOne({ _id: req.params.id });
    if (!post) throw notFound('Article');
    return sendPost(req, reply, post, true);
  });

  app.get<{ Params: { slug: string } }>('/categories/:slug', async (req, reply) => {
    const found = await store.categories.findOne({ slug: req.params.slug });
    if (!found) return send404(req, reply);
    const s = await shell(req);
    const others = [s.header, s.footer].filter((c) => c !== null).map((c) => c.layout);
    const linked = await withLayouts({ ...s.ctx, title: found.name }, data, { sections: [] }, others);
    const ctx = await withImages(linked, others, linked.posts);
    return html(reply, renderDocument({ ...s, ctx, content: null, head: { title: found.name, description: found.description, canonical: `${base(req)}/categories/${found.slug}` }, children: <CategoryView category={found} ctx={ctx} /> }));
  });

  app.get('/recherche', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req, reply) => {
    const s = await shell(req);
    const q = (req.query as Record<string, unknown>).q;
    const query = typeof q === 'string' ? q.trim().slice(0, MAX_QUERY) : '';
    const found = await search(store, query, { templates: s.ctx.blockTemplates, language: s.ctx.language, timeZone: s.settings.timeZone, vars: s.ctx.vars, connected: Boolean(s.viewer), homePageId: s.settings.homePageId, page: s.ctx.pageNumber });
    const others = [s.header, s.footer].filter((c) => c !== null).map((c) => c.layout);
    const linked = await withLayouts({ ...s.ctx, title: 'Recherche' }, data, { sections: [] }, others);
    const ctx = await withImages(linked, others, linked.posts);
    return html(reply, renderDocument({ ...s, ctx, content: null, head: { title: 'Recherche', noindex: true }, children: <SearchView query={query} found={found} /> }));
  });

  async function reserved(formId: string): Promise<boolean> {
    const settings = await getSettings(store);
    const [templates, pages, posts] = await Promise.all([store.blockTemplates.find().toArray(), store.pages.find({ published: { $ne: null } }).toArray(), store.posts.find(onlinePosts(settings)).toArray()]);
    const ctx = { blockTemplates: templates, language: settings.language };
    return isReservedForm(pages.map((p) => ({ ...p, published: expandContent(p.published, ctx) })), posts.map((p) => expandLayout(p.layout, templates, settings.language)), formId);
  }

  app.post<{ Params: { id: string }; Body: Record<string, unknown> }>('/forms/:id', { config: { rateLimit: { max: 8, timeWindow: '1 minute' } }, bodyLimit: 256 * 1024 }, async (req, reply) => {
    const form = await store.forms.findOne({ _id: req.params.id });
    if (!form) throw notFound('Formulaire');
    const body = req.body ?? {};
    const raw = typeof body._page === 'string' ? body._page : '/';
    const page = /^\/(?![/\\])[^\s\\]*$/.test(raw) ? raw.split(/[?#]/)[0] : '/';
    const wantsJson = req.headers.accept?.includes('application/json');
    if (!(await sessionUser(store, req)) && (await reserved(form._id))) throw new HttpError(401, 'Connectez-vous pour envoyer ce formulaire');
    const result = validateSubmission(form, body);
    // Champ piège rempli : on répond comme si tout allait bien, sans rien enregistrer.
    const trapped = Boolean(body._site_web);
    if (!trapped && !result.ok) {
      if (wantsJson) return reply.code(400).send({ error: 'Vérifiez les champs indiqués.', fields: result.errors });
      return reply.redirect(`${page}?erreur=${form._id}#form-${form._id}`, 303);
    }
    if (!trapped) {
      await store.submissions.insertOne({ _id: newId(), formId: form._id, values: result.values, page, createdAt: new Date().toISOString() });
      // Sans attendre : la réponse est enregistrée, et le visiteur n'a pas à subir la lenteur ou la panne du serveur SMTP.
      const { send } = mailer;
      if (form.notifyEmail && send) {
        const { siteName } = await getSettings(store);
        void send(submissionMail(form, result.values, { to: form.notifyEmail, siteName, page, publicUrl: env.publicUrl }))
          .catch((e: unknown) => req.log.warn(e, 'Avis de formulaire non envoyé'));
      }
    }
    if (wantsJson) return { message: form.successMessage };
    return reply.redirect(`${page}?envoye=${form._id}#form-${form._id}`, 303);
  });

  app.get('/', async (req, reply) => {
    const settings = await getSettings(store);
    const page = await store.pages.findOne({ _id: settings.homePageId, published: { $ne: null } });
    if (page) return sendPage(req, reply, page);
    if (!(await store.users.countDocuments({}, { limit: 1 }))) return reply.redirect('/admin/setup');
    return send404(req, reply);
  });

  app.get<{ Params: { '*': string } }>('/*', async (req, reply) => {
    const slug = req.params['*'].replace(/\/+$/, '');
    const page = await store.pages.findOne({ slug, kind: 'page', published: { $ne: null } });
    if (!page) return send404(req, reply);
    const settings = await getSettings(store);
    if (page._id === settings.homePageId) return reply.redirect('/', 302);
    return sendPage(req, reply, page);
  });
}
