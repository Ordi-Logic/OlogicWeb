import { z } from 'zod';
import { BLOCKS, getBlock } from '@ologic/blocks';
import { cssProblem, hasRole, slugify, zContent, zTokens, type Activity, type Category, type Form, type Mailing, type MediaItem, type Order, type Page, type Poll, type Post, type Product, type Role, type Settings, type StatsReport, type T, type Theme, ANY_MODULE } from '@ologic/shared';
import { buildLayout, describeLayout, zAiSections } from './layout';
import type { ToolSpec } from './providers';

/*
 * Ce que l'IA peut faire. Chaque outil passe par les routes de l'API avec la session de la personne : ses droits, la
 * validation, le nettoyage, les versions et la licence s'appliquent comme depuis l'administration.
 * Aucun outil ne supprime, et aucun ne renvoie de donnée personnelle.
 */

export interface ToolContext {
  call: <R>(method: 'GET' | 'POST' | 'PUT', url: string, payload?: unknown) => Promise<R>;
  t: T;
  /** Contenus créés par l'IA dans cette conversation. */
  created: ReadonlySet<string>;
}

/** Ce qu'une action fera, établi avant de l'exécuter. */
export interface Plan { confirm: boolean; summary: string; detail?: string; link?: string; /** État de la cible : l'action échoue s'il a changé. */ stamp?: string | number }
export interface Outcome { data: unknown; summary: string; link?: string; created?: string }

export interface Tool {
  name: string;
  description: string;
  role: Role | readonly Role[];
  input: z.ZodType;
  plan?: (input: never, ctx: ToolContext) => Promise<Plan> | Plan;
  run: (input: never, ctx: ToolContext, stamp?: string | number) => Promise<Outcome>;
}

function tool<S extends z.ZodType>(t: Omit<Tool, 'input' | 'plan' | 'run'> & { input: S; plan?: (input: z.output<S>, ctx: ToolContext) => Promise<Plan> | Plan; run: (input: z.output<S>, ctx: ToolContext, stamp?: string | number) => Promise<Outcome> }): Tool {
  return t as unknown as Tool;
}

const omit = <T extends object>(o: T, ...keys: string[]) => Object.fromEntries(Object.entries(o).filter(([k]) => !keys.includes(k))) as Partial<T>;
const zById = z.object({ id: z.string().min(1).max(64) });
const none = z.object({});
const id = encodeURIComponent;
/** Outil de lecture : `label` est affiché dans la discussion. */
const reader = <S extends z.ZodType>(name: string, description: string, input: S, label: (t: T) => string, run: (input: z.output<S>, ctx: ToolContext) => Promise<unknown>, role: Tool['role'] = 'lecture') =>
  tool({ name, description, role, input, run: async (i, ctx) => ({ data: await run(i, ctx), summary: label(ctx.t) }) });

const changed = (input: object) => Object.keys(input).filter((k) => k !== 'id').join(', ');

/* ---------- Pages ---------- */
const pageInput = {
  seoTitle: z.string().max(200).optional(),
  seoDescription: z.string().max(500).optional(),
  sections: zAiSections.optional(),
};
const zNewPage = z.object({ title: z.string().min(1).max(200), slug: z.string().max(200).optional(), ...pageInput });
const zPageEdit = z.object({ id: z.string(), title: z.string().min(1).max(200).optional(), slug: z.string().max(200).optional(), ...pageInput });
const getPage = (ctx: ToolContext, pageId: string) => ctx.call<Page>('GET', `/api/pages/${id(pageId)}`);
const pageDraft = (page: Page, i: z.output<typeof zPageEdit>) => {
  const draft = zContent.parse(page.draft);
  return {
    ...draft,
    title: i.title ?? draft.title,
    seo: { ...draft.seo, title: i.seoTitle ?? draft.seo.title, description: i.seoDescription ?? draft.seo.description },
    layout: i.sections ? buildLayout(i.sections, draft.layout) : draft.layout,
  };
};
const pageLink = (p: Page) => `/admin/pages/${p._id}`;

const pageTools: Tool[] = [
  reader('list_pages', 'List the pages of the site.', none, (t) => t('Lecture des pages'), (_, ctx) => ctx.call('GET', '/api/pages')),
  reader('get_page', 'Read the draft of a page: title, address, SEO and content.', zById, (t) => t('Lecture d’une page'), async (i, ctx) => {
    const p = await getPage(ctx, i.id);
    return { id: p._id, kind: p.kind, title: p.draft.title, slug: p.slug, published: p.published !== null, seo: p.draft.seo, sections: describeLayout(zContent.parse(p.draft).layout) };
  }),
  tool({
    name: 'create_page', role: 'web', input: zNewPage,
    description: 'Create a new page as an unpublished draft.',
    plan: (i, ctx) => ({ confirm: false, summary: ctx.t('Créer la page « {title} »', { title: i.title }) }),
    run: async (i, ctx) => {
      const page = await ctx.call<Page>('POST', '/api/pages', { title: i.title, slug: i.slug ? slugify(i.slug) : '' });
      const draft = pageDraft(page, { ...i, id: page._id, slug: undefined });
      await ctx.call('PUT', `/api/pages/${page._id}`, { version: page.version, slug: page.slug, draft });
      return { data: { id: page._id, slug: page.slug }, summary: ctx.t('Page « {title} » créée en brouillon', { title: i.title }), link: pageLink(page), created: page._id };
    },
  }),
  tool({
    name: 'update_page', role: 'web', input: zPageEdit,
    description: 'Modify the draft of a page. `sections` replaces the whole content: read the page first and keep the ids of what you keep. The published page only changes with publish_page.',
    plan: async (i, ctx) => {
      const p = await getPage(ctx, i.id);
      const moves = Boolean(p.published && i.slug !== undefined && slugify(i.slug) !== p.slug);
      return { confirm: moves || !ctx.created.has(p._id), summary: ctx.t('Modifier la page « {title} »', { title: p.draft.title }), detail: ctx.t('Champs modifiés : {fields}', { fields: changed(i) }), link: `/api/pages/${p._id}/preview`, stamp: p.version };
    },
    run: async (i, ctx, stamp) => {
      const p = await getPage(ctx, i.id);
      await ctx.call('PUT', `/api/pages/${p._id}`, { version: stamp ?? p.version, slug: i.slug === undefined ? p.slug : slugify(i.slug), draft: pageDraft(p, i) });
      return { data: { id: p._id, ok: true }, summary: ctx.t('Brouillon de la page « {title} » modifié', { title: i.title ?? p.draft.title }), link: pageLink(p) };
    },
  }),
  tool({
    name: 'publish_page', role: 'web', input: zById,
    description: 'Publish the current draft of a page. The person has to approve it.',
    plan: async (i, ctx) => {
      const p = await getPage(ctx, i.id);
      return { confirm: true, summary: ctx.t('Publier la page « {title} »', { title: p.draft.title }), link: `/api/pages/${p._id}/preview`, stamp: p.version };
    },
    run: async (i, ctx, stamp) => {
      const p = await ctx.call<Page>('POST', `/api/pages/${id(i.id)}/publish`, { version: stamp });
      return { data: { id: p._id, published: true }, summary: ctx.t('Page « {title} » publiée', { title: p.draft.title }), link: pageLink(p) };
    },
  }),
];

/* ---------- Articles et catégories ---------- */
const postFields = {
  excerpt: z.string().max(1000).optional(),
  cover: z.string().max(2000).optional().describe('Image url from list_media'),
  categories: z.array(z.string()).max(20).optional().describe('Category ids'),
  startDate: z.string().optional().describe('YYYY-MM-DD, empty for none'),
  endDate: z.string().optional().describe('YYYY-MM-DD, empty for none'),
  sections: zAiSections.optional(),
};
const zNewPost = z.object({ title: z.string().min(1).max(200), slug: z.string().max(200).optional(), ...postFields });
const zPostEdit = z.object({ id: z.string(), title: z.string().min(1).max(200).optional(), ...postFields });
const getPost = (ctx: ToolContext, postId: string) => ctx.call<Post>('GET', `/api/posts/${id(postId)}`);
const postBody = ({ sections, ...rest }: Partial<z.output<typeof zPostEdit>>, previous?: Post) => ({ ...omit(rest, 'id'), ...(sections && { layout: buildLayout(sections, previous?.layout), html: '' }) });
const postLink = (p: Post) => `/admin/articles/${p._id}`;

async function freePostSlug(ctx: ToolContext, wanted: string) {
  const taken = new Set((await ctx.call<Post[]>('GET', '/api/posts')).map((p) => p.slug));
  const base = wanted.slice(0, 190) || 'article';
  let slug = base;
  for (let n = 2; taken.has(slug); n++) slug = `${base}-${n}`;
  return slug;
}

const postTools: Tool[] = [
  reader('list_posts', 'List the articles (most recent first).', none, (t) => t('Lecture des articles'), async (_, ctx) =>
    (await ctx.call<Post[]>('GET', '/api/posts')).slice(0, 200).map((p) => ({ id: p._id, title: p.title, slug: p.slug, status: p.status, publishedAt: p.publishedAt, categories: p.categories }))),
  reader('get_post', 'Read an article.', zById, (t) => t('Lecture d’un article'), async (i, ctx) => {
    const p = await getPost(ctx, i.id);
    return { id: p._id, title: p.title, slug: p.slug, status: p.status, excerpt: p.excerpt, cover: p.cover, categories: p.categories, startDate: p.startDate, endDate: p.endDate, ...(p.html && { html: p.html }), sections: describeLayout(p.layout) };
  }),
  tool({
    name: 'create_post', role: 'web', input: zNewPost,
    description: 'Create a new article as an unpublished draft. Write the text in `paragraph` and `title` blocks.',
    plan: (i, ctx) => ({ confirm: false, summary: ctx.t('Créer l’article « {title} »', { title: i.title }) }),
    run: async (i, ctx) => {
      const slug = await freePostSlug(ctx, slugify(i.slug || i.title));
      const p = await ctx.call<Post>('POST', '/api/posts', { ...postBody(i), title: i.title, slug, status: 'draft' });
      return { data: { id: p._id, slug: p.slug }, summary: ctx.t('Article « {title} » créé en brouillon', { title: p.title }), link: postLink(p), created: p._id };
    },
  }),
  tool({
    name: 'update_post', role: 'web', input: zPostEdit,
    description: 'Modify an article. Changes to a published article go live immediately. `sections` replaces the whole content: read the article first and keep the ids of what you keep.',
    plan: async (i, ctx) => {
      const p = await getPost(ctx, i.id);
      const live = p.status === 'published';
      return { confirm: live || !ctx.created.has(p._id), summary: live ? ctx.t('Modifier l’article en ligne « {title} »', { title: p.title }) : ctx.t('Modifier l’article « {title} »', { title: p.title }), detail: ctx.t('Champs modifiés : {fields}', { fields: changed(i) }), link: `/api/posts/${p._id}/preview`, stamp: p.updatedAt };
    },
    run: async (i, ctx, stamp) => {
      const p = await getPost(ctx, i.id);
      await ctx.call('PUT', `/api/posts/${p._id}`, { ...p, ...postBody(i, p), updatedAt: stamp ?? p.updatedAt });
      return { data: { id: p._id, ok: true }, summary: ctx.t('Article « {title} » modifié', { title: i.title ?? p.title }), link: postLink(p) };
    },
  }),
  tool({
    name: 'publish_post', role: 'web', input: zById,
    description: 'Publish a draft article. The person has to approve it.',
    plan: async (i, ctx) => {
      const p = await getPost(ctx, i.id);
      return { confirm: true, summary: ctx.t('Publier l’article « {title} »', { title: p.title }), link: `/api/posts/${p._id}/preview`, stamp: p.updatedAt };
    },
    run: async (i, ctx, stamp) => {
      const p = await getPost(ctx, i.id);
      await ctx.call('PUT', `/api/posts/${p._id}`, { ...p, status: 'published', updatedAt: stamp });
      return { data: { id: p._id, published: true }, summary: ctx.t('Article « {title} » publié', { title: p.title }), link: postLink(p) };
    },
  }),
  reader('list_categories', 'List the article categories.', none, (t) => t('Lecture des catégories'), async (_, ctx) =>
    (await ctx.call<Category[]>('GET', '/api/categories')).map((c) => ({ id: c._id, name: c.name, slug: c.slug, parentId: c.parentId }))),
  tool({
    name: 'create_category', role: 'web',
    input: z.object({ name: z.string().min(1).max(80), description: z.string().max(500).optional(), parentId: z.string().optional() }),
    description: 'Create an article category. It is visible right away, so the person has to approve it.',
    plan: (i, ctx) => ({ confirm: true, summary: ctx.t('Créer la catégorie « {name} »', { name: i.name }) }),
    run: async (i, ctx) => {
      const c = await ctx.call<Category>('POST', '/api/categories', i);
      return { data: { id: c._id }, summary: ctx.t('Catégorie « {name} » créée', { name: c.name }), link: '/admin/categories' };
    },
  }),
  reader('list_media', 'List the images and documents of the media library.', none, (t) => t('Lecture des médias'), async (_, ctx) =>
    (await ctx.call<MediaItem[]>('GET', '/api/media')).slice(0, 200).map((m) => ({ filename: m.filename, type: m.contentType, url: m.url })), ANY_MODULE),
  reader('list_block_types', 'List the block types available for page and article content.', none, (t) => t('Lecture des blocs'), async () =>
    BLOCKS.map((b) => ({ type: b.type, label: b.label, description: b.description, defaultSpan: b.defaultSpan }))),
  reader('get_block_type', 'Properties of one block type.', z.object({ type: z.string() }), (t) => t('Lecture des blocs'), async (i) => {
    const b = getBlock(i.type);
    if (!b) throw new Error(`Unknown block type: ${i.type}`);
    return { type: b.type, schema: z.toJSONSchema(b.schema, { io: 'input', unrepresentable: 'any' }), defaults: b.defaults };
  }),
];

/* ---------- Thèmes ---------- */
const themeFields = {
  description: z.string().max(500).optional(),
  tokens: zTokens.partial().optional().describe('Colors, fonts and sizes'),
  css: z.string().max(100_000).optional(),
};
const checkCss = (css: string | undefined) => {
  const problem = css ? cssProblem(css) : null;
  if (problem) throw new Error(`Invalid CSS: ${problem}`);
};
const themeLink = (t: Theme) => `/admin/themes/${t._id}`;
const getTheme = (ctx: ToolContext, themeId: string) => ctx.call<Theme>('GET', `/api/themes/${id(themeId)}`);

const themeTools: Tool[] = [
  reader('list_themes', 'List the themes and tell which one is active.', none, (t) => t('Lecture des thèmes'), async (_, ctx) => {
    const { activeThemeId } = await ctx.call<Settings>('GET', '/api/settings');
    return (await ctx.call<Theme[]>('GET', '/api/themes')).map((t) => ({ id: t._id, name: t.name, description: t.description, active: t._id === activeThemeId }));
  }),
  reader('get_theme', 'Read the colors, fonts, sizes and CSS of a theme.', zById, (t) => t('Lecture d’un thème'), async (i, ctx) => {
    const t = await getTheme(ctx, i.id);
    return { id: t._id, name: t.name, description: t.description, tokens: t.tokens, css: t.css };
  }),
  tool({
    name: 'create_theme', role: 'admin',
    input: z.object({ name: z.string().min(1).max(200), ...themeFields }),
    description: 'Create a theme. It stays inactive until activate_theme.',
    plan: (i, ctx) => ({ confirm: false, summary: ctx.t('Créer le thème « {name} »', { name: i.name }) }),
    run: async (i, ctx) => {
      checkCss(i.css);
      const t = await ctx.call<Theme>('POST', '/api/themes', i);
      return { data: { id: t._id }, summary: ctx.t('Thème « {name} » créé', { name: t.name }), link: themeLink(t), created: t._id };
    },
  }),
  tool({
    name: 'update_theme', role: 'admin',
    input: z.object({ id: z.string(), name: z.string().min(1).max(200).optional(), ...themeFields }),
    description: 'Modify a theme. Given tokens are merged with the current ones; css replaces the current CSS.',
    plan: async (i, ctx) => {
      const t = await getTheme(ctx, i.id);
      const active = (await ctx.call<Settings>('GET', '/api/settings')).activeThemeId === t._id;
      return { confirm: active || !ctx.created.has(t._id), summary: active ? ctx.t('Modifier le thème actif « {name} »', { name: t.name }) : ctx.t('Modifier le thème « {name} »', { name: t.name }), detail: ctx.t('Champs modifiés : {fields}', { fields: changed(i) }), link: themeLink(t), stamp: t.updatedAt };
    },
    run: async (i, ctx, stamp) => {
      checkCss(i.css);
      const t = await getTheme(ctx, i.id);
      const { tokens } = i;
      const rest = omit(i, 'id', 'tokens');
      await ctx.call('PUT', `/api/themes/${t._id}`, { ...t, ...rest, tokens: { ...t.tokens, ...tokens, colors: { ...t.tokens.colors, ...tokens?.colors }, parts: { ...t.tokens.parts, ...tokens?.parts } }, updatedAt: stamp ?? t.updatedAt });
      return { data: { id: t._id, ok: true }, summary: ctx.t('Thème « {name} » modifié', { name: i.name ?? t.name }), link: themeLink(t) };
    },
  }),
  tool({
    name: 'activate_theme', role: 'admin', input: zById,
    description: 'Use a theme on the public site. The person has to approve it.',
    plan: async (i, ctx) => {
      const t = await getTheme(ctx, i.id);
      return { confirm: true, summary: ctx.t('Activer le thème « {name} » sur le site', { name: t.name }), link: themeLink(t) };
    },
    run: async (i, ctx) => {
      const t = await getTheme(ctx, i.id);
      await ctx.call('PUT', '/api/settings', { activeThemeId: t._id });
      return { data: { id: t._id, active: true }, summary: ctx.t('Thème « {name} » activé', { name: t.name }), link: themeLink(t) };
    },
  }),
];

/* ---------- Rapports : des agrégats calculés ici, jamais les fiches des personnes ---------- */
const SOLD = new Set(['paid', 'ready', 'shipped', 'done']);
const zDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional();
const withoutEmails = (s: string) => s.replace(/[^\s/?&=]+(@|%40)[^\s/?&=]+/gi, '…');

export function salesReport(orders: Order[], from = '', to = '9999') {
  const period = orders.filter((o) => o.createdAt.slice(0, 10) >= from && o.createdAt.slice(0, 10) <= to);
  const byStatus: Record<string, number> = {};
  const months: Record<string, { orders: number; total: number }> = {};
  const products: Record<string, { quantity: number; amount: number }> = {};
  for (const o of period) {
    byStatus[o.status] = (byStatus[o.status] ?? 0) + 1;
    if (!SOLD.has(o.status)) continue;
    const month = (months[`${o.createdAt.slice(0, 7)} ${o.currency}`] ??= { orders: 0, total: 0 });
    month.orders++;
    month.total += o.totals.total;
    for (const l of o.lines) {
      const p = (products[`${l.name}${l.variantName ? ` (${l.variantName})` : ''} ${o.currency}`] ??= { quantity: 0, amount: 0 });
      p.quantity += l.qty;
      p.amount += l.qty * l.unitPrice;
    }
  }
  return { amountsAreInCents: true, ordersByStatus: byStatus, salesByMonth: months, salesByProduct: products };
}

const reportTools: Tool[] = [
  reader('report_traffic', 'Visits and page views of the site.', z.object({ days: z.union([z.literal(7), z.literal(30), z.literal(365)]).default(30) }), (t) => t('Statistiques de fréquentation'), async (i, ctx) => {
    const r = await ctx.call<StatsReport>('GET', `/api/stats?days=${i.days}`);
    const clean = (l: StatsReport['pages']) => l.map((x) => ({ key: withoutEmails(x.key), views: x.views }));
    return { ...r, pages: clean(r.pages), sources: clean(r.sources) };
  }),
  reader('report_sales', 'Shop sales: orders by status, sales by month and by product.', z.object({ from: zDay, to: zDay }), (t) => t('Rapport des ventes'), async (i, ctx) =>
    salesReport(await ctx.call<Order[]>('GET', '/api/orders'), i.from, i.to), 'boutique'),
  reader('report_stock', 'Products of the shop and their stock.', none, (t) => t('Rapport du stock'), async (_, ctx) => {
    const stock = await ctx.call<Record<string, number>>('GET', '/api/shop/stock');
    return { products: (await ctx.call<Product[]>('GET', '/api/products')).map((p) => ({ id: p._id, name: p.name, status: p.status, price: p.price, variants: p.variants.map((v) => ({ id: v.id, name: v.name, price: v.price })) })), stockByProductOrVariant: stock };
  }, ['lecture', 'boutique']),
  reader('report_forms', 'Number of responses received by each form.', none, (t) => t('Rapport des formulaires'), async (_, ctx) =>
    Promise.all((await ctx.call<Form[]>('GET', '/api/forms')).map(async (f) => {
      const r = await ctx.call<{ total: number; items: { createdAt: string }[] }>('GET', `/api/forms/${f._id}/submissions`);
      return { form: f.name, responses: r.total, lastResponseAt: r.items[0]?.createdAt ?? null };
    })), 'web'),
  reader('report_polls', 'Poll results: counts per choice (free text answers are withheld).', none, (t) => t('Rapport des sondages'), async (_, ctx) =>
    Promise.all((await ctx.call<Poll[]>('GET', '/api/polls')).slice(0, 50).map(async (p) => {
      const tally = omit(await ctx.call<Record<string, unknown>>('GET', `/api/polls/${p._id}/results`), 'texts');
      return { poll: p.name, questions: p.fields.map((f) => ({ name: f.name, label: f.label })), results: tally };
    })), 'web'),
  reader('report_activities', 'Activities and number of registered persons.', none, (t) => t('Rapport des activités'), async (_, ctx) => {
    const counts = await ctx.call<Record<string, unknown>>('GET', '/api/registrations/counts');
    return (await ctx.call<Activity[]>('GET', '/api/activities')).slice(0, 200).map((a) => ({ title: a.title, date: a.date, registrations: counts[a._id] ?? { confirmed: 0, waiting: 0 } }));
  }, ['lecture', 'activites']),
  reader('report_mailings', 'Group emails: recipients, sent and failed.', none, (t) => t('Rapport des courriels'), async (_, ctx) =>
    (await ctx.call<Mailing[]>('GET', '/api/mailings')).map((m) => ({ subject: m.subject, status: m.status, createdAt: m.createdAt, recipients: m.total, sent: m.sent, failed: m.failed })), 'admin'),
  reader('report_site_check', 'Problems found on the site: broken links, missing descriptions, etc.', none, (t) => t('Vérification du site'), (_, ctx) => ctx.call('GET', '/api/check')),
  reader('report_missing_addresses', 'Addresses visitors asked for that do not exist.', none, (t) => t('Adresses introuvables'), async (_, ctx) =>
    (await ctx.call<{ missing: { path: string; count: number; lastAt: string }[] }>('GET', '/api/redirects')).missing.map((m) => ({ path: withoutEmails(m.path.split('?')[0]!), count: m.count, lastAt: m.lastAt }))),
];

const ALL: Tool[] = [...pageTools, ...postTools, ...themeTools, ...reportTools];

/** Les outils que le niveau de la personne permet; l'API refuserait les autres de toute façon. */
export const toolsFor = (roles: Role[]) => ALL.filter((t) => hasRole(roles, t.role));

export const toolSpecs = (tools: Tool[]): ToolSpec[] =>
  tools.map((t) => {
    return { name: t.name, description: t.description, schema: omit(z.toJSONSchema(t.input, { io: 'input', unrepresentable: 'any' }) as Record<string, unknown>, '$schema') };
  });

