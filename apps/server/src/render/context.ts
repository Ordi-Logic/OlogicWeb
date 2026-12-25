import { collectHeadings, type RenderContext } from '@ologic/blocks';
import { zSettings, type Layout, type Page, type Settings, type Theme } from '@ologic/shared';
import type { DataService } from '../data/bindings';
import type { Store } from '../store';

export const getSettings = async (store: Store): Promise<Settings> => (await store.settings.findOne({ _id: 'site' })) ?? zSettings.parse({});

export async function getTheme(store: Store, settings: Settings): Promise<Theme | null> {
  return (await store.themes.findOne({ _id: settings.activeThemeId })) ?? (await store.themes.findOne());
}

/** Tout ce dont les blocs ont besoin, sauf les données liées et les titres propres à une page. */
export async function siteContext(store: Store, settings: Settings, mode: RenderContext['mode']): Promise<RenderContext> {
  const [pages, menus, forms, posts] = await Promise.all([
    store.pages.find({ kind: 'page', published: { $ne: null } }, { projection: { slug: 1, 'published.title': 1 } }).sort({ slug: 1 }).toArray(),
    store.menus.find().toArray(),
    store.forms.find().toArray(),
    store.posts.find({ status: 'published' }, { projection: { html: 0 } }).sort({ publishedAt: -1 }).limit(1000).toArray(),
  ]);
  return {
    mode,
    siteName: settings.siteName,
    language: settings.language,
    pages: pages.map((p) => ({ _id: p._id, slug: p.slug, title: p.published!.title, isHome: p._id === settings.homePageId })),
    menus,
    forms,
    posts: posts.map(({ _id, title, slug, excerpt, cover, category, publishedAt }) => ({ _id, title, slug, excerpt, cover, category, publishedAt })),
    headings: [],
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
  const blocks = [main, ...others].flatMap((l) => l.sections.flatMap((s) => s.blocks));
  const rows = await data.resolveAll(blocks, onError);
  return { ...ctx, data: rows, headings: collectHeadings(main, rows) };
}

export async function getZones(store: Store): Promise<{ header: Page | null; footer: Page | null }> {
  const [header, footer] = await Promise.all([store.pages.findOne({ kind: 'header' }), store.pages.findOne({ kind: 'footer' })]);
  return { header, footer };
}
