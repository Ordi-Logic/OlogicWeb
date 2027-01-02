import type { FastifyBaseLogger, FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { currentLayout, expandLayout, fillPost, type RenderContext } from '@ologic/blocks';
import { allBlocks, createT, translate, dayIn, groupLimit, localActivity, localCategory, localForm, localSettings, mainLang, newId, postPeriod, prefixed, secondLang, validateSubmission, type Block, type BlockTemplate, type Content, type Lang, type Layout, type Page, type Poll, type Post, type Settings, type Side, type ZoneKind } from '@ologic/shared';
import type { Activities } from '../activities';
import { registerFeeds } from './feeds';
import type { Locate } from '../geocode';
import { registerSignup } from './signup';
import { CART_COOKIE, registerShopPages } from './shop';
import type { Shop } from '../shop/service';
import { registerUnsubscribe } from './unsubscribe';
import { registerNewsletter } from './newsletter';
import { registerPollPages, voterOf } from './poll';
import { CommentsSection, registerCommentPages } from './comments';
import { approvedComments } from '../comments';
import type { Polls } from '../polls';
import type { Mailings } from '../mailings';
import { LOGIN_PATH, registerMembers, safePath, type SendView } from '../auth/members';
import { sessionUser } from '../auth/plugin';
import { checkCaptcha, newChallenge } from '../captcha';
import type { Authenticate } from '../auth/routes';
import type { DataService } from '../data/bindings';
import type { Store, UserDoc } from '../store';
import type { Env } from '../env';
import { HttpError, notFound } from '../errors';
import type { Images } from '../images';
import { submissionMail, type Mailer } from '../mail';
import { escapeHtml } from '../sanitize';
import { blockTemplatesFor, expandContent, getSettings, getTheme, getZones, siteContext, withLayouts } from './context';
import { MAX_QUERY, search } from '../search';
import { CategoryView, Message, PostView, renderDocument, SearchView } from './document';
import { pageLang, siteLang } from '../i18n';
import { isReserved, onlinePosts, publicContent, publicLayout } from './visibility';
import { createMissingHandler } from '../redirects';
import type { Stats } from '../stats';
import type { License } from '../license';

export function registerPublic(app: FastifyInstance, store: Store, data: DataService, env: Env, mailer: Mailer, images: Images, authenticate: Authenticate, sendAdminReset: (user: UserDoc, log: FastifyBaseLogger) => Promise<void>, stats: Stats, activities: Activities, mailings: Mailings, polls: Polls, license: License, shop: Shop, locate: Locate) {
  const base = (req: FastifyRequest) => env.publicUrl || `${req.protocol}://${req.host}`;
  const canSubscribe = () => mailings.ready() && license.has('mailings');
  const html = (reply: FastifyReply, body: string) => reply.type('text/html; charset=utf-8').header('cache-control', // Une page avec sondage dépend des témoins de la personne.
    reply.request.user || body.includes('class="ol-poll"') || body.includes('class="ol-cart-link"') ? 'private, no-cache' : 'no-cache').send(body);

  /** Seconde langue d'une requête ou d'un document; `null` dans la langue principale. */
  const secondOf = (settings: Settings, lang: Lang | undefined) => (lang && lang === secondLang(settings) ? lang : null);

  /** La même chose dans chaque langue; à défaut d'équivalent, l'accueil de cette langue. */
  function alternates(settings: Settings, second: Lang | null, path: { main?: string; other?: string }) {
    const other = secondLang(settings);
    if (!other) return [];
    const main = mainLang(settings);
    return [
      { lang: main, href: path.main ?? '/', current: !second, exact: path.main !== undefined },
      { lang: other, href: prefixed(`/${other}`, path.other ?? '/'), current: Boolean(second), exact: path.other !== undefined },
    ];
  }

  const zonesOf = (s: Record<'header' | 'footer' | Side, Content | null>) => [s.header, s.left, s.right, s.footer].filter((c) => c !== null);

  async function shell(req: FastifyRequest, draft?: Page, lang: Lang | undefined = req.raw.olLang) {
    const [stored, viewer] = await Promise.all([getSettings(store), sessionUser(store, req)]);
    const second = secondOf(stored, lang);
    const settings = second ? localSettings(stored, second) : stored;
    const [theme, zones, ctx, cart] = await Promise.all([getTheme(store, stored), getZones(store, second), siteContext(store, stored, 'public', viewer, second ?? undefined), shop.cartOf(req.cookies[CART_COOKIE])]);
    ctx.cartCount = cart?.lines.reduce((n, l) => n + l.qty, 0) ?? 0;
    const shown = <C extends Page['published']>(content: C) => {
      const visible = viewer ? expandContent(content, ctx) : publicContent(expandContent(content, ctx));
      return visible && { ...visible, layout: currentLayout(visible.layout, ctx.today) };
    };
    /** La version publiée, ou le brouillon de la zone qu'on prévisualise. */
    const zone = (kind: ZoneKind, page: Page | null): Content | null => shown(draft?.kind === kind ? draft.draft : (page?.published ?? null));
    const q = req.query as Record<string, unknown>;
    const str = (v: unknown) => (typeof v === 'string' ? v : '');
    return {
      log: req.log,
      mention: !license.has('white-label'),
      settings,
      stored,
      second,
      theme,
      viewer,
      header: zone('header', zones.header),
      footer: zone('footer', zones.footer),
      left: zone('sidebar-left', zones.left),
      right: zone('sidebar-right', zones.right),
      ctx: { ...ctx, alternates: alternates(stored, second, {}), canRegister: settings.registration && license.has('members'), canSubscribe: canSubscribe(), canReset: Boolean(mailer.send && env.publicUrl), path: prefixed(ctx.base, req.url.split('?')[0]), url: base(req) + prefixed(ctx.base, req.url.split('?')[0]), pageNumber: Math.max(1, Math.floor(Number(q.page)) || 1), formSent: str(q.envoye), formError: str(q.erreur) },
    };
  }

  /** Un sondage réservé par son réglage, ou publié seulement dans du contenu réservé. */
  const membersOnly = async (poll: Poll) => poll.access === 'members' || reserved('poll', poll._id);

  /** Formulaires d'inscription que des blocs Activité affichent, tels que la personne qui consulte les voit. */
  async function signupStates(req: FastifyRequest, ctx: RenderContext, blocks: Block[]): Promise<RenderContext['signups']> {
    const forms = blocks.filter((b) => b.type === 'activity' && b.props.format === 'form');
    if (!forms.length) return undefined;
    // La prochaine activité dépend des filtres du bloc : toutes les activités à venir sont alors préparées.
    const chosen = new Set(forms.map((b) => (b.props.choice === 'chosen' ? b.props.activityId : null)));
    const ids = (ctx.activities ?? []).filter((a) => chosen.has(a._id) || (chosen.has(null) && a.signup)).map((a) => a._id);
    const found = await store.activities.find({ _id: { $in: ids } }).toArray();
    const user = await sessionUser(store, req);
    const pro = activities.pro();
    return Object.fromEntries(await Promise.all(found.map(async (a) => {
      const mine = user ? await activities.of(a._id, user) : null;
      // Sans le Pro : une personne par inscription et aucune question ajoutée.
      const shown = localActivity(pro ? a : { ...a, fields: [], maxPersons: 1 }, ctx.base ? ctx.lang : null);
      return [a._id, { fields: shown.fields ?? [], maxPersons: groupLimit(shown), capacity: a.capacity, name: user?.name, phone: user?.phone, ...(mine && { mine: { status: mine.status, persons: mine.persons ?? 1 } }) }] as const;
    })));
  }

  /** `withLayouts`, avec l'état des sondages et des inscriptions affichés pour la personne qui consulte. */
  async function linkLayouts(req: FastifyRequest, ...[ctx, service, main, others, onError]: Parameters<typeof withLayouts>): Promise<RenderContext> {
    const linked = await withLayouts(ctx, service, main, others, onError);
    const blocks = [main, ...others].flatMap(allBlocks);
    const signups = await signupStates(req, linked, blocks);
    if (signups) linked.signups = signups;
    const shown = new Set(blocks.filter((b) => b.type === 'poll').map((b) => b.props.pollId));
    const found = linked.polls?.filter((p) => shown.has(p._id)) ?? [];
    if (!found.length) return linked;
    const states = await polls.states(found, await voterOf(store, req), linked.today, membersOnly);
    // Un sondage public publié seulement pour les membres invite à se connecter.
    const list = await Promise.all(linked.polls!.map(async (p) => (shown.has(p._id) && !linked.viewer && (await membersOnly(p)) ? { ...p, access: 'members' as const } : p)));
    return { ...linked, polls: list, pollStates: states };
  }

  /** Ajoute les dimensions des images citées, pour proposer des variantes adaptées à l'écran, et la taille des documents. */
  const withImages = async (ctx: RenderContext, ...shown: unknown[]): Promise<RenderContext> => ({ ...ctx, ...(await images.sizesIn([ctx.data, ctx.menus, ctx.posts.map((p) => p.cover), ...shown])) });

  async function sendPage(req: FastifyRequest, reply: FastifyReply, page: Page, preview = false) {
    const s = await shell(req, preview ? page : undefined, preview ? page.lang : req.raw.olLang);
    const full = page.kind !== 'page' ? null : preview ? page.draft : page.published!;
    if (!preview && full?.visibility === 'members' && !s.viewer) return reply.redirect(`${LOGIN_PATH}?suite=${encodeURIComponent(safePath(req.url, '/'))}`, 302);
    const expanded = expandContent(full, s.ctx);
    const visible = s.viewer ? expanded : publicContent(expanded);
    const content = visible && { ...visible, layout: currentLayout(visible.layout, s.ctx.today) };
    // Avant de calculer le reste : une barre masquée ne doit ni charger ses données ni apporter son CSS.
    const hidden = content?.hideSidebars ?? [];
    if (hidden.includes('left')) s.left = null;
    if (hidden.includes('right')) s.right = null;
    const others = zonesOf(s).map((c) => c.layout);
    const originalId = page.translationOf ?? page._id;
    const isHome = originalId === s.settings.homePageId;
    const address = base(req) + prefixed(s.ctx.base, isHome ? '/' : `/${page.slug}`);
    // En aperçu, les liens de partage visent la page publique et non l'adresse de l'aperçu.
    const shared = { ...s.ctx, url: page.kind === 'page' ? address : '', title: isHome ? s.settings.siteName : (content?.title ?? s.settings.siteName) };
    const other = secondLang(s.stored);
    if (other && page.kind === 'page') {
      const find = (filter: object) => store.pages.findOne({ ...filter, published: { $ne: null } }, { projection: { slug: 1 } });
      const [main, translation] = await Promise.all([find({ _id: originalId }), find({ translationOf: originalId, lang: other })]);
      const path = (p: { slug: string } | null) => (p ? (isHome ? '/' : `/${p.slug}`) : undefined);
      shared.alternates = alternates(s.stored, s.second, { main: path(main), other: path(translation) });
    }
    const linked = await linkLayouts(req, shared, data, content?.layout ?? { sections: [] }, others, (id, message) => req.log.warn({ block: id, message }, 'Source de données indisponible'));
    const ctx = await withImages(linked, content, others, linked.posts);
    const seo = content?.seo;
    if (!preview) stats.count(req, prefixed(s.ctx.base, isHome ? '/' : `/${page.slug}`), s.stored);
    return html(reply, renderDocument({
      ...s,
      ctx,
      content,
      notice: preview ? createT(s.ctx.lang)('Aperçu du brouillon : cette version n’est pas visible du public.') : undefined,
      head: {
        title: seo?.title || (isHome ? s.settings.siteName : (content?.title ?? createT(s.ctx.lang)('Aperçu'))),
        description: seo?.description || (isHome ? s.settings.description : ''),
        image: seo?.image,
        noindex: preview || seo?.noindex,
        canonical: preview ? undefined : address,
      },
    }));
  }

  async function send404(req: FastifyRequest, reply: FastifyReply) {
    const s = await shell(req);
    const others = zonesOf(s).map((c) => c.layout);
    const ctx = await withImages(await linkLayouts(req, s.ctx, data, { sections: [] }, others), others);
    reply.code(404);
    const t = createT(ctx.lang);
    return html(reply, renderDocument({ ...s, ctx, content: null, head: { title: t('Page introuvable'), noindex: true }, children: <Message lang={ctx.lang} base={ctx.base} title={t('Page introuvable')} text={t('Cette adresse n’existe pas ou n’est plus publiée.')} /> }));
  }

  const missing = createMissingHandler(store, send404);

  /** Pages de l'espace membre : l'habillage du site autour d'un contenu fourni. */
  const view: SendView = async (req, reply, title, children, head) => {
    const s = await shell(req);
    const others = zonesOf(s).map((c) => c.layout);
    const ctx = await withImages(await linkLayouts(req, { ...s.ctx, title, url: '' }, data, { sections: [] }, others), others);
    return reply.type('text/html; charset=utf-8').header('cache-control', 'no-store').send(renderDocument({ ...s, ctx, content: null, head: { title, noindex: true, ...head }, children: <article className="ol-post"><h1>{title}</h1>{children}</article> }));
  };
  registerMembers(app, { store, env, mailer, mailings, authenticate, sendAdminReset, view, license });
  registerUnsubscribe(app, { store, mailings, view });
  registerNewsletter(app, { store, env, mailer, mailings, view, canSubscribe });
  registerSignup(app, { store, env, activities, view, locate });
  registerShopPages(app, {
    store,
    env,
    shop,
    view,
    missing: (req, reply) => missing(req, reply),
    context: async (req) => withImages((await shell(req)).ctx),
    page: async (req, reply, slug) => {
      const settings = await getSettings(store);
      const page = await store.pages.findOne({ slug, kind: 'page', published: { $ne: null }, lang: secondOf(settings, req.raw.olLang) });
      return page ? sendPage(req, reply, page) : null;
    },
  });
  registerCommentPages(app, { store, missing: (req, reply) => missing(req, reply) });
  registerPollPages(app, {
    store,
    polls,
    view,
    membersOnly,
    context: async (req, poll) => {
      const s = await shell(req);
      const block = { sections: [{ id: 's', blocks: [{ id: 'p', type: 'poll', props: { pollId: poll._id } }] }] } as unknown as Layout;
      const linked = await linkLayouts(req, s.ctx, data, block, []);
      return { ...linked, path: prefixed(linked.base, `/sondages/${poll._id}`), today: dayIn(s.settings.timeZone) };
    },
  });

  app.get<{ Params: { id: string } }>('/api/pages/:id/preview', { config: { access: 'lecture' } }, async (req, reply) => {
    const page = await store.pages.findOne({ _id: req.params.id });
    if (!page) throw notFound('Page');
    return sendPage(req, reply, page, true);
  });

  registerFeeds(app, store, base);

  app.get('/robots.txt', async (req, reply) => reply.type('text/plain').send(`User-agent: *\nDisallow: /admin\nDisallow: /api\nSitemap: ${base(req)}/sitemap.xml\n`));

  app.get('/sitemap.xml', async (req, reply) => {
    const settings = await getSettings(store);
    const second = secondLang(settings);
    const [pages, posts, categories] = await Promise.all([
      store.pages.find({ kind: 'page', published: { $ne: null }, 'published.seo.noindex': { $ne: true }, 'published.visibility': { $ne: 'members' } }, { projection: { slug: 1, lang: 1, translationOf: 1 } }).toArray(),
      store.posts.find(onlinePosts(settings), { projection: { slug: 1, lang: 1, categories: 1 } }).toArray(),
      store.categories.find().toArray(),
    ]);
    const products = await store.products.find({ status: 'published' }, { projection: { slug: 1 } }).toArray();
    // Une page publiée à l'adresse « boutique » est déjà traitée avec les pages.
    const catalogue = products.length > 0 && !(await store.pages.findOne({ kind: 'page', slug: 'boutique', published: { $ne: null } }));
    const urls = (second ? [null, second] : [null]).flatMap((lang) => {
      const own = <D extends { lang?: Lang }>(docs: D[]) => docs.filter((d) => (d.lang ?? null) === lang);
      // Une catégorie sans article publié n'a rien à montrer aux moteurs de recherche.
      const used = new Set(own(posts).flatMap((p) => p.categories ?? []));
      const listed = categories.filter((c) => used.has(c._id) || categories.some((x) => x.parentId === c._id && used.has(x._id)));
      return [
        ...own(pages).map((p) => ((p.translationOf ?? p._id) === settings.homePageId ? '/' : `/${p.slug}`)),
        ...own(posts).map((p) => `/articles/${p.slug}`),
        ...listed.map((c) => `/categories/${c.slug}`),
        ...(catalogue ? ['/boutique'] : []),
        ...products.map((p) => `/boutique/produit/${p.slug}`),
      ].map((path) => prefixed(lang ? `/${lang}` : '', path));
    });
    return reply.type('application/xml').send(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.map((u) => `<url><loc>${escapeHtml(base(req) + u)}</loc></url>`).join('')}</urlset>`);
  });

  async function sendPost(req: FastifyRequest, reply: FastifyReply, found: Post, preview = false) {
    const s = await shell(req, undefined, preview ? found.lang : req.raw.olLang);
    const post = fillPost(found, s.ctx.vars);
    const expanded = expandLayout(post.layout, s.ctx.blockTemplates, s.ctx.language);
    const layout = currentLayout(s.viewer ? expanded : publicLayout(expanded), s.ctx.today);
    const others = zonesOf(s).map((c) => c.layout);
    const address = base(req) + prefixed(s.ctx.base, `/articles/${post.slug}`);
    const shared = { ...s.ctx, title: post.title, url: address };
    const other = secondLang(s.stored);
    if (other) {
      const originalId = found.translationOf ?? found._id;
      const find = (filter: object) => store.posts.findOne({ ...onlinePosts(s.settings), ...filter }, { projection: { slug: 1 } });
      const [main, translation] = await Promise.all([find({ _id: originalId }), find({ translationOf: originalId, lang: other })]);
      const path = (p: { slug: string } | null) => (p ? `/articles/${p.slug}` : undefined);
      shared.alternates = alternates(s.stored, s.second, { main: path(main), other: path(translation) });
    }
    const linked = await linkLayouts(req, shared, data, layout, others, (id, message) => req.log.warn({ block: id, message }, 'Source de données indisponible'));
    const ctx = await withImages(linked, layout, others, post.cover, post.html);
    if (!preview) stats.count(req, prefixed(s.ctx.base, `/articles/${post.slug}`), s.stored);
    // L'aperçu montre le texte seul : on ne commente pas un brouillon.
    const comments = preview || s.settings.comments === 'off' ? null : await approvedComments(store, found._id);
    return html(reply, renderDocument({
      ...s,
      ctx,
      content: null,
      // Les blocs sont stylés comme ceux d'une page.
      extra: [{ layout, css: '' }],
      notice: !preview ? undefined : createT(s.ctx.lang)(post.status === 'published' && postPeriod(post, dayIn(s.settings.timeZone)) !== 'en-ligne' ? 'Aperçu : cet article n’est pas en ligne actuellement.' : 'Aperçu du brouillon : cette version n’est pas visible du public.'),
      head: { title: post.title, description: post.excerpt, image: post.cover, type: 'article', noindex: preview, canonical: preview ? undefined : address },
      // Un article dont tous les blocs sont hors période ne reprend pas son ancien texte.
      children: (
        <PostView post={{ ...post, layout, html: post.layout.sections.some((x) => x.blocks.length) ? '' : post.html }} ctx={ctx}>
          {comments && <CommentsSection comments={comments} post={post} access={s.settings.comments} viewer={s.viewer} ctx={ctx} />}
        </PostView>
      ),
    }));
  }

  app.get<{ Params: { slug: string } }>('/articles/:slug', async (req, reply) => {
    const settings = await getSettings(store);
    const found = await store.posts.findOne({ ...onlinePosts(settings), slug: req.params.slug, lang: secondOf(settings, req.raw.olLang) });
    return found ? sendPost(req, reply, found) : missing(req, reply);
  });

  app.get<{ Params: { id: string } }>('/api/posts/:id/preview', { config: { access: 'lecture' } }, async (req, reply) => {
    const post = await store.posts.findOne({ _id: req.params.id });
    if (!post) throw notFound('Article');
    return sendPost(req, reply, post, true);
  });

  app.get<{ Params: { slug: string } }>('/categories/:slug', async (req, reply) => {
    const found = await store.categories.findOne({ slug: req.params.slug });
    if (!found) return missing(req, reply);
    const s = await shell(req);
    const others = zonesOf(s).map((c) => c.layout);
    const category = localCategory(found, s.second);
    const path = `/categories/${found.slug}`;
    const linked = await linkLayouts(req, { ...s.ctx, title: category.name, alternates: alternates(s.stored, s.second, { main: path, other: path }) }, data, { sections: [] }, others);
    const ctx = await withImages(linked, others, linked.posts);
    stats.count(req, prefixed(s.ctx.base, path), s.stored);
    return html(reply, renderDocument({ ...s, ctx, content: null, head: { title: category.name, description: category.description, canonical: base(req) + prefixed(ctx.base, path), feed: { title: `${category.name} · ${ctx.siteName}`, href: prefixed(ctx.base, `${path}/rss.xml`) } }, children: <CategoryView category={category} ctx={ctx} /> }));
  });

  app.get('/recherche', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req, reply) => {
    const s = await shell(req);
    const q = (req.query as Record<string, unknown>).q;
    const query = typeof q === 'string' ? q.trim().slice(0, MAX_QUERY) : '';
    const found = await search(store, query, { templates: s.ctx.blockTemplates, language: s.ctx.language, timeZone: s.settings.timeZone, vars: s.ctx.vars, connected: Boolean(s.viewer), homePageId: s.settings.homePageId, page: s.ctx.pageNumber, lang: s.second });
    const others = zonesOf(s).map((c) => c.layout);
    const title = createT(s.ctx.lang)('Recherche');
    const linked = await linkLayouts(req, { ...s.ctx, title, alternates: alternates(s.stored, s.second, { main: '/recherche', other: '/recherche' }) }, data, { sections: [] }, others);
    const ctx = await withImages(linked, others, linked.posts);
    return html(reply, renderDocument({ ...s, ctx, content: null, head: { title, noindex: true }, children: <SearchView lang={ctx.lang} base={ctx.base} query={query} found={found} /> }));
  });

  async function reserved(type: 'form' | 'poll', id: string): Promise<boolean> {
    const settings = await getSettings(store);
    const [templates, pages, posts] = await Promise.all([store.blockTemplates.find().toArray(), store.pages.find({ published: { $ne: null } }).toArray(), store.posts.find(onlinePosts(settings)).toArray()]);
    // Chaque document est déplié avec les blocs modèles de sa langue.
    const second = secondLang(settings);
    const byLang = new Map<Lang | undefined, BlockTemplate[]>([[undefined, await blockTemplatesFor(store, null)]]);
    if (second) byLang.set(second, await blockTemplatesFor(store, second));
    const of = (lang: Lang | undefined) => byLang.get(lang) ?? templates;
    return isReserved(
      pages.map((p) => ({ ...p, published: expandContent(p.published, { blockTemplates: of(p.lang), language: settings.language }) })),
      posts.map((p) => expandLayout(p.layout, of(p.lang), settings.language)),
      type,
      id,
    );
  }

  app.get<{ Params: { id: string } }>('/forms/:id/captcha', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req, reply) => {
    const form = await store.forms.findOne({ _id: req.params.id });
    if (!form?.captcha) throw notFound('Formulaire');
    reply.header('cache-control', 'no-store');
    return newChallenge(store, form._id);
  });

  app.post<{ Params: { id: string }; Body: Record<string, unknown> }>('/forms/:id', { config: { rateLimit: { max: 8, timeWindow: '1 minute' } }, bodyLimit: 256 * 1024 }, async (req, reply) => {
    const form = await store.forms.findOne({ _id: req.params.id });
    if (!form) throw notFound('Formulaire');
    const body = req.body ?? {};
    const raw = typeof body._page === 'string' ? body._page : '/';
    const page = /^\/(?![/\\])[^\s\\]*$/.test(raw) ? raw.split(/[?#]/)[0] : '/';
    const wantsJson = req.headers.accept?.includes('application/json');
    if (!(await sessionUser(store, req)) && (await reserved('form', form._id))) throw new HttpError(401, 'Connectez-vous pour envoyer ce formulaire');
    const lang = await pageLang(store, req);
    const result = validateSubmission(form, body);
    // Champ piège rempli : on répond comme si tout allait bien, sans rien enregistrer.
    const trapped = Boolean(body._site_web);
    if (!trapped && !result.ok) {
      if (wantsJson) return reply.code(400).send({ error: translate(lang, 'Vérifiez les champs indiqués.'), fields: Object.fromEntries(Object.entries(result.errors).map(([k, v]) => [k, translate(lang, v)])) });
      return reply.redirect(`${page}?erreur=${form._id}#form-${form._id}`, 303);
    }
    if (!trapped && form.captcha && !(await checkCaptcha(store, form._id, body._captcha))) {
      if (wantsJson) return reply.code(400).send({ error: translate(lang, 'La vérification anti-robot a échoué. Réessayez.') });
      return reply.redirect(`${page}?erreur=${form._id}#form-${form._id}`, 303);
    }
    if (!trapped) {
      await store.submissions.insertOne({ _id: newId(), formId: form._id, values: result.values, page, createdAt: new Date().toISOString() });
      // Sans attendre : la réponse est enregistrée, et le visiteur n'a pas à subir la lenteur ou la panne du serveur SMTP.
      const { send } = mailer;
      if (form.notifyEmail && send) {
        const { siteName } = await getSettings(store);
        void send(submissionMail(form, result.values, { to: form.notifyEmail, siteName, page, publicUrl: env.publicUrl, lang: await siteLang(store) }))
          .catch((e: unknown) => req.log.warn(e, 'Avis de formulaire non envoyé'));
      }
    }
    const second = secondOf(await getSettings(store), req.raw.olLang);
    if (wantsJson) return { message: localForm(form, second).successMessage };
    return reply.redirect(`${page}?envoye=${form._id}#form-${form._id}`, 303);
  });

  app.get('/', async (req, reply) => {
    const settings = await getSettings(store);
    const second = secondOf(settings, req.raw.olLang);
    const page = await store.pages.findOne({ ...(second ? { translationOf: settings.homePageId, lang: second } : { _id: settings.homePageId }), published: { $ne: null } });
    if (page) return sendPage(req, reply, page);
    if (second) {
      // Accueil non traduit : celui de la langue principale.
      delete req.raw.olLang;
      return reply.redirect('/', 302);
    }
    if (!(await store.users.countDocuments({}, { limit: 1 }))) return reply.redirect('/admin/setup');
    return send404(req, reply);
  });

  app.get<{ Params: { '*': string } }>('/*', async (req, reply) => {
    const slug = req.params['*'].replace(/\/+$/, '');
    const settings = await getSettings(store);
    const page = await store.pages.findOne({ slug, kind: 'page', published: { $ne: null }, lang: secondOf(settings, req.raw.olLang) });
    if (!page) return missing(req, reply);
    if ((page.translationOf ?? page._id) === settings.homePageId) return reply.redirect('/', 302);
    return sendPage(req, reply, page);
  });
}
