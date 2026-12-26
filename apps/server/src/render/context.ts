import { collectHeadings, dateVars, expandLayout, fillPost, type RenderContext } from '@ologic/blocks';
import { allBlocks, zMenu, zSettings, type Content, type Layout, type Menu, type MenuLeaf, type Page, type Role, type Settings, type Theme } from '@ologic/shared';
import type { DataService } from '../data/bindings';
import type { Store } from '../store';
import { onlinePosts } from './visibility';

/** La relecture ajoute les réglages apparus depuis l'enregistrement. */
export const getSettings = async (store: Store): Promise<Settings> => zSettings.parse((await store.settings.findOne({ _id: 'site' })) ?? {});

export async function getTheme(store: Store, settings: Settings): Promise<Theme | null> {
  return (await store.themes.findOne({ _id: settings.activeThemeId })) ?? (await store.themes.findOne());
}

/** Retire les éléments de menu qui ne s'adressent pas à cette personne. */
function menuFor(menu: Menu, connected: boolean): Menu {
  const keep = <T extends MenuLeaf>(list: T[]) => list.filter((i) => i.visibility !== (connected ? 'guests' : 'members'));
  return { ...menu, items: keep(menu.items).map((i) => ({ ...i, children: keep(i.children).map((g) => ({ ...g, children: keep(g.children) })) })) };
}

/** Tout ce dont les blocs ont besoin, sauf les données liées et les titres propres à une page. */
export async function siteContext(store: Store, settings: Settings, mode: RenderContext['mode'], viewer: { name: string; role?: Role } | null = null): Promise<RenderContext> {
  const [pages, menus, forms, posts, categories, blockTemplates] = await Promise.all([
    store.pages.find({ kind: 'page', published: { $ne: null } }, { projection: { slug: 1, 'published.title': 1, 'published.visibility': 1 } }).sort({ slug: 1 }).toArray(),
    store.menus.find().toArray(),
    store.forms.find().toArray(),
    store.posts.find(onlinePosts(settings), { projection: { html: 0, layout: 0 } }).sort({ publishedAt: -1 }).limit(1000).toArray(),
    store.categories.find().sort({ name: 1 }).toArray(),
    store.blockTemplates.find().sort({ name: 1 }).toArray(),
  ]);
  const vars = {
    ...Object.fromEntries(settings.variables.map((v) => [v.name, v.value])),
    ...dateVars(settings.language, settings.timeZone),
    site: settings.siteName,
    visiteur: viewer?.name ?? '',
  };
  return {
    mode,
    siteName: settings.siteName,
    language: settings.language,
    // Sur le site, un visiteur anonyme ne voit pas les liens de menu vers les pages réservées.
    pages: pages.filter((p) => mode === 'edit' || viewer || p.published!.visibility !== 'members').map((p) => ({ _id: p._id, slug: p.slug, title: p.published!.title, isHome: p._id === settings.homePageId })),
    // La lecture complète les menus enregistrés avant l'ajout de nouveaux réglages.
    menus: menus.map((m) => zMenu.parse(m)).map((m) => (mode === 'edit' ? m : menuFor(m, Boolean(viewer)))),
    forms,
    blockTemplates,
    posts: posts.map(({ _id, title, slug, excerpt, cover, categories, publishedAt }) => fillPost({ _id, title, slug, excerpt, cover, categories: categories ?? [], publishedAt }, vars)),
    categories: categories.map(({ _id, name, slug, parentId, description }) => ({ _id, name, slug, parentId, description })),
    viewer: mode === 'public' && viewer ? { name: viewer.name, staff: Boolean(viewer.role && viewer.role !== 'membre') } : null,
    canRegister: false,
    headings: [],
    vars,
    data: {},
    path: '/',
    url: '',
    title: settings.siteName,
    pageNumber: 1,
    formSent: '',
    formError: '',
  };
}

export async function withLayouts(ctx: RenderContext, data: DataService, main: Layout, others: Layout[], onError?: (id: string, message: string) => void): Promise<RenderContext> {
  const blocks = [main, ...others].flatMap(allBlocks);
  const rows = await data.resolveAll(blocks, onError);
  return { ...ctx, data: rows, headings: collectHeadings(main, rows, { ...ctx.vars, page: ctx.title }) };
}

export async function getZones(store: Store): Promise<{ header: Page | null; footer: Page | null }> {
  const [header, footer] = await Promise.all([store.pages.findOne({ kind: 'header' }), store.pages.findOne({ kind: 'footer' })]);
  return { header, footer };
}

/** Déplie les blocs modèles d'un contenu, avant de retirer ce qui est réservé et de calculer le reste. */
export const expandContent = <C extends Content | null>(content: C, ctx: Pick<RenderContext, 'blockTemplates' | 'language'>): C =>
  content && { ...content, layout: expandLayout(content.layout, ctx.blockTemplates, ctx.language) };
