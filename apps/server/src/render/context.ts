import { collectHeadings, dateVars, expandLayout, fillPost, type ActivitySummary, type PageRef, type ProductSummary, type RenderContext } from '@ologic/blocks';
import { allBlocks, dayIn, headCount, isStaff, langOf, localCategory, localActivity, localForm, localPoll, localSettings, localProduct, priceRange, stockKey, signupOpen, secondLang, zMenu, zSettings, ZONE_KINDS, type BlockTemplate, type Content, type Lang, type Layout, type Menu, type MenuLeaf, type Page, type Role, type Settings, type Side, type Theme, type ZoneKind } from '@ologic/shared';
import type { DataService } from '../data/bindings';
import type { Store } from '../store';
import { onlinePosts } from './visibility';

/** La relecture ajoute les réglages apparus depuis l'enregistrement. */
export const getSettings = async (store: Store): Promise<Settings> => zSettings.parse((await store.settings.findOne({ _id: 'site' })) ?? {});

export async function getTheme(store: Store, settings: Settings): Promise<Theme | null> {
  return (await store.themes.findOne({ _id: settings.activeThemeId })) ?? (await store.themes.findOne());
}

/** Documents d'une langue : les originaux n'ont pas de `lang`. */
export const inLang = (second: Lang | null) => ({ lang: second });

/** Retire les éléments de menu qui ne s'adressent pas à cette personne. */
function menuFor(menu: Menu, connected: boolean): Menu {
  const keep = <T extends MenuLeaf>(list: T[]) => list.filter((i) => i.visibility !== (connected ? 'guests' : 'members'));
  return { ...menu, items: keep(menu.items).map((i) => ({ ...i, children: keep(i.children).map((g) => ({ ...g, children: keep(g.children) })) })) };
}

/**
 * Menus ou blocs modèles dans une langue : la traduction prend l'identifiant de l'original, pour que les blocs qui le
 * désignent l'affichent. Elle reste aussi sous le sien, pour un bloc qui la choisit directement.
 */
function translated<D extends { _id: string; lang?: Lang; translationOf?: string }>(docs: D[], second: Lang | null): D[] {
  const own = new Map(docs.filter((d) => second && d.lang === second).map((d) => [d.translationOf, d]));
  return [...docs.filter((d) => !d.lang).map((d) => ({ ...(own.get(d._id) ?? d), _id: d._id })), ...own.values()];
}

/** Liens vers les pages publiées; dans la seconde langue, une page non traduite garde son adresse d'origine. */
function pageRefs(pages: Page[], settings: Settings, second: Lang | null): PageRef[] {
  const own = new Map(pages.filter((p) => second && p.lang === second).map((p) => [p.translationOf, p]));
  return pages
    .filter((p) => !p.lang)
    .map((p) => {
      const t = own.get(p._id);
      const shown = t ?? p;
      const isHome = p._id === settings.homePageId;
      const path = isHome ? '/' : `/${shown.slug}`;
      return {
        _id: p._id, slug: shown.slug, title: shown.published!.title, isHome,
        ...(second && { href: t ? (isHome ? `/${second}` : `/${second}${path}`) : path, translationId: t?._id, untranslated: !t }),
      };
    });
}

/** Blocs modèles à déplier pour cette langue. */
export const blockTemplatesFor = async (store: Store, second: Lang | null): Promise<BlockTemplate[]> => translated(await store.blockTemplates.find().sort({ name: 1 }).toArray(), second);

/** Activités pour les blocs, avec l'état des inscriptions. */
async function activitiesFor(store: Store, second: Lang | null, today: string): Promise<ActivitySummary[]> {
  const found = (await store.activities.find().sort({ date: -1 }).limit(500).toArray()).filter((a) => !a.google?.removed);
  return Promise.all(
    found.map(async (a) => {
      const { _id, title, date, endDate, time, endTime, place, description, category } = localActivity(a, second);
      const signup = signupOpen(a, today);
      const places = signup && a.capacity > 0 ? Math.max(0, a.capacity - headCount(await store.registrations.find({ activityId: _id, status: 'confirmed' }, { projection: { persons: 1 } }).toArray())) : null;
      // Les activités enregistrées avant les catégories n'en ont pas.
      return { _id, title, date, endDate, time, endTime, place, description, access: a.access, deadline: a.deadline, category: a.category ?? '', categoryLabel: category ?? '', signup, expired: a.open && !signup, full: places === 0, places };
    }),
  );
}

/** Produits publiés, dans l'ordre de leur nom. */
export async function productsFor(store: Store, second: Lang | null): Promise<ProductSummary[]> {
  const found = await store.products.find({ status: 'published' }).sort({ name: 1 }).limit(500).toArray();
  if (!found.length) return [];
  const stock = new Map((await store.shopStock.find().toArray()).map((s) => [s._id, s.quantity]));
  return found.map((product) => {
    const p = localProduct(product, second);
    const options = p.variants.length ? p.variants.map((v) => ({ id: v.id, tracked: v.trackStock })) : [{ id: '', tracked: p.trackStock }];
    const { from, varies } = priceRange(p);
    return { _id: p._id, name: p.name, slug: p.slug, image: p.images[0] ?? '', category: p.category, price: from, varies, soldOut: options.every((o) => o.tracked && !stock.get(stockKey(p._id, o.id))), ...(p.kind === 'don' && { donation: true }) };
  });
}

/** Tout ce dont les blocs ont besoin, sauf les données liées et les titres propres à une page. */
export async function siteContext(store: Store, settings: Settings, mode: RenderContext['mode'], viewer: { name: string; roles?: Role[] } | null = null, lang?: Lang): Promise<RenderContext> {
  const bilingual = secondLang(settings);
  const second = lang && lang === bilingual ? lang : null;
  const local = second ? localSettings(settings, second) : settings;
  const today = dayIn(local.timeZone);
  const [pages, menus, forms, polls, posts, categories, blockTemplates, activities, products, shop] = await Promise.all([
    store.pages.find({ kind: 'page', published: { $ne: null } }, { projection: { slug: 1, lang: 1, translationOf: 1, 'published.title': 1, 'published.visibility': 1 } }).sort({ slug: 1 }).toArray(),
    store.menus.find().toArray(),
    store.forms.find().toArray(),
    store.polls.find().toArray(),
    store.posts.find({ ...onlinePosts(settings), ...inLang(second) }, { projection: { html: 0, layout: 0 } }).sort({ publishedAt: -1 }).limit(1000).toArray(),
    store.categories.find().sort({ name: 1 }).toArray(),
    blockTemplatesFor(store, second),
    activitiesFor(store, second, today),
    productsFor(store, second),
    store.shopSettings.findOne({ _id: 'shop' }),
  ]);
  const vars = {
    ...Object.fromEntries(local.variables.map((v) => [v.name, v.value])),
    ...dateVars(local.language, local.timeZone),
    site: local.siteName,
    visiteur: viewer?.name ?? '',
  };
  return {
    mode,
    siteName: local.siteName,
    language: local.language,
    lang: langOf(local.language),
    base: second ? `/${second}` : '',
    // Sur le site, un visiteur anonyme ne voit pas les liens de menu vers les pages réservées.
    pages: pageRefs(pages.filter((p) => mode === 'edit' || viewer || p.published!.visibility !== 'members'), settings, second),
    // La lecture complète les menus enregistrés avant l'ajout de nouveaux réglages.
    menus: translated(menus.map((m) => zMenu.parse(m)), second).map((m) => (mode === 'edit' ? m : menuFor(m, Boolean(viewer)))),
    forms: forms.map((f) => localForm(f, second)),
    polls: polls.map((p) => localPoll(p, second)),
    blockTemplates,
    activities,
    products,
    currency: shop?.currency ?? 'CAD',
    posts: posts.map(({ _id, title, slug, excerpt, cover, categories, publishedAt }) => fillPost({ _id, title, slug, excerpt, cover, categories: categories ?? [], publishedAt }, vars)),
    categories: categories.map((c) => localCategory(c, second)).map(({ _id, name, slug, parentId, description }) => ({ _id, name, slug, parentId, description })),
    viewer: mode === 'public' && viewer ? { name: viewer.name, staff: isStaff(viewer.roles ?? []) } : null,
    canRegister: false,
    canSubscribe: false,
    canReset: false,
    headings: [],
    vars,
    data: {},
    path: '/',
    today,
    timeZone: local.timeZone,
    url: '',
    title: local.siteName,
    pageNumber: 1,
    formSent: '',
    formError: '',
  };
}

export async function withLayouts(ctx: RenderContext, data: DataService, main: Layout, others: Layout[], onError?: (id: string, message: string) => void): Promise<RenderContext> {
  const blocks = [main, ...others].flatMap(allBlocks);
  const rows = await data.resolveAll(blocks, onError, ctx.base ? ctx.lang : null, ctx.today);
  return { ...ctx, data: rows, headings: collectHeadings(main, rows, { ...ctx.vars, page: ctx.title }) };
}

/** Zones communes; leur traduction publiée les remplace dans la seconde langue. */
export async function getZones(store: Store, second: Lang | null = null): Promise<Record<'header' | 'footer' | Side, Page | null>> {
  const zone = async (kind: ZoneKind) => {
    const own = second ? await store.pages.findOne({ kind, lang: second }) : null;
    return own?.published ? own : store.pages.findOne({ kind, lang: null });
  };
  const [header, left, right, footer] = await Promise.all(ZONE_KINDS.map(zone));
  return { header, left, right, footer };
}

/** Déplie les blocs modèles d'un contenu, avant de retirer ce qui est réservé et de calculer le reste. */
export const expandContent = <C extends Content | null>(content: C, ctx: Pick<RenderContext, 'blockTemplates' | 'language'>): C =>
  content && { ...content, layout: expandLayout(content.layout, ctx.blockTemplates, ctx.language) };
