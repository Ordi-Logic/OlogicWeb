// Recherche du site : parcours des pages, des articles et des produits publiés, à chaque demande et sans index. Même code pour les deux modes de stockage.
import sanitizeHtml from 'sanitize-html';
import { currentLayout, expandLayout, fillPost, fillProps, fillVars, getBlock, type Vars } from '@ologic/blocks';
import { dayIn, localProduct, prefixed, type Block, type BlockTemplate, type Lang, type Layout } from '@ologic/shared';
import { onlinePosts, publicContent, publicLayout } from './render/visibility';
import type { Store } from './store';

export const SEARCH_PAGE_SIZE = 10;
export const MAX_QUERY = 200;
const MAX_TERMS = 10;
const EXCERPT = 180;

export interface SearchResult { title: string; href: string; excerpt: string }
export interface SearchResults { results: SearchResult[]; total: number; page: number; pages: number }
interface Candidate { title: string; href: string; text: string; date: string }

/** Sans casse ni accents; « œ » vaut « oe » et les deux apostrophes se confondent. */
export const fold = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/œ/g, 'oe').replace(/æ/g, 'ae').replace(/’/g, "'");

const BLOCK_TAGS = /<\/?(?:p|br|h[1-6]|li|ul|ol|div|table|tr|td|th|blockquote|pre|hr|figure|figcaption|img)\b/gi;
const ENTITIES: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" };

export const htmlText = (html: string) =>
  sanitizeHtml(html.replace(BLOCK_TAGS, ' $&'), { allowedTags: [], allowedAttributes: {} }).replace(/&(?:amp|lt|gt|quot|#39);/g, (e) => ENTITIES[e]);

/** Blocs dont les textes sont des libellés d'interface, pas du contenu. */
const INTERFACE_BLOCKS = new Set(['menu', 'login', 'search', 'share']);
const TEXT_KINDS = new Set(['text', 'textarea', 'richtext']);

/** Textes saisis d'un bloc tels qu'affichés : ce que des données liées remplacent ne compte pas. */
function blockText(block: Block, vars: Vars): string[] {
  if (block.inner) return [layoutText(block.inner, vars)];
  const def = getBlock(block.type);
  if (!def || INTERFACE_BLOCKS.has(block.type)) return [];
  const props = fillProps(def, { ...(def.defaults as object), ...block.props }, vars);
  const html = new Set(def.htmlProps);
  const bound = new Set(Object.keys(block.binding?.map ?? {}));
  const out: string[] = [];
  const add = (value: unknown, path: string) => {
    if (typeof value === 'string' && value) out.push(html.has(path) ? htmlText(value) : value);
  };
  for (const f of def.fields) {
    if (f.when && props[f.when.key] !== f.when.is) continue;
    if (TEXT_KINDS.has(f.kind)) {
      if (!bound.has(f.key)) add(props[f.key], f.key);
    } else if (f.kind === 'items' && !(block.binding && def.bindsList)) {
      for (const item of (props[f.key] ?? []) as Record<string, unknown>[])
        for (const sub of f.fields) if (TEXT_KINDS.has(sub.kind)) add(item[sub.key], `${f.key}.${sub.key}`);
    }
  }
  return out;
}

function layoutText(layout: Layout, vars: Vars): string {
  return layout.sections.flatMap((s) => [...(s.collapse ? [fillVars(s.collapse.title, vars)] : []), ...s.blocks.flatMap((b) => safeText(b, vars))]).join(' ');
}

/** Un bloc illisible n'est pas cherché : il ne doit pas faire échouer toute la recherche. */
function safeText(block: Block, vars: Vars): string[] {
  try {
    return blockText(block, vars);
  } catch {
    return [];
  }
}

/** Passage autour du premier mot trouvé, coupé entre deux mots. */
export function excerptOf(text: string, terms: string[]): string {
  const clean = text.replace(/\s+/g, ' ').trim().normalize('NFC');
  // La forme sans accents peut changer de longueur : on note d'où vient chacun de ses caractères.
  let folded = '';
  const origin: number[] = [];
  let at = 0;
  for (const char of clean) {
    const f = fold(char);
    folded += f;
    for (let i = 0; i < f.length; i++) origin.push(at);
    at += char.length;
  }
  const found = terms.map((t) => folded.indexOf(t)).filter((i) => i >= 0);
  let start = found.length ? Math.max(0, origin[Math.min(...found)] - EXCERPT / 3) : 0;
  if (start > 0) start = clean.indexOf(' ', start) + 1 || start;
  let end = Math.min(clean.length, start + EXCERPT);
  if (end < clean.length) end = clean.lastIndexOf(' ', end) > start ? clean.lastIndexOf(' ', end) : end;
  return (start > 0 ? '… ' : '') + clean.slice(start, end) + (end < clean.length ? ' …' : '');
}

async function candidates(store: Store, { vars, connected, homePageId, templates, language, timeZone, lang = null }: SearchOptions): Promise<Candidate[]> {
  const [pages, posts, products] = await Promise.all([
    store.pages.find({ kind: 'page', published: { $ne: null }, lang }).toArray(),
    store.posts.find({ ...onlinePosts({ timeZone }), lang }).toArray(),
    store.products.find({ status: 'published' }).toArray(),
  ]);
  const base = lang ? `/${lang}` : '';
  const today = dayIn(timeZone);
  const fromPages = pages
    .filter((p) => !p.published!.seo?.noindex && (connected || p.published!.visibility !== 'members'))
    .map((p): Candidate => {
      // Le contenu réservé est retiré avant la recherche, pour qu'un visiteur ne puisse pas le deviner.
      const expanded = { ...p.published!, layout: expandLayout(p.published!.layout, templates, language) };
      const content = connected ? expanded : publicContent(expanded);
      const title = fillVars(content.title, vars);
      return { title, href: prefixed(base, (p.translationOf ?? p._id) === homePageId ? '/' : `/${p.slug}`), text: layoutText(currentLayout(content.layout, today), { ...vars, page: title }), date: p.publishedAt ?? '' };
    });
  const fromPosts = posts.map((found): Candidate => {
    const p = fillPost(found, vars);
    const expanded = expandLayout(p.layout, templates, language);
    const body = `${htmlText(p.html)} ${layoutText(currentLayout(connected ? expanded : publicLayout(expanded), today), { ...vars, page: p.title })}`;
    return { title: p.title, href: prefixed(base, `/articles/${p.slug}`), text: `${p.excerpt} ${body}`, date: p.publishedAt ?? '' };
  });
  const fromProducts = products.map((found): Candidate => {
    const p = localProduct(found, lang);
    return { title: p.name, href: prefixed(base, `/boutique/produit/${p.slug}`), text: `${p.description} ${p.category}`, date: p.createdAt };
  });
  return [...fromPages, ...fromPosts, ...fromProducts];
}

export interface SearchOptions { lang?: Lang | null; templates?: BlockTemplate[]; timeZone: string; language: string; vars: Vars; connected: boolean; homePageId: string; page: number }

/** Tous les mots doivent être présents; un mot dans le titre passe devant, puis le plus récent. */
export async function search(store: Store, query: string, options: SearchOptions): Promise<SearchResults> {
  const terms = [...new Set(fold(query).split(/\s+/).filter(Boolean))].slice(0, MAX_TERMS);
  if (!terms.length) return { results: [], total: 0, page: 1, pages: 1 };
  const matches = (await candidates(store, options))
    .flatMap((c) => {
      const title = fold(c.title);
      const all = `${title} ${fold(c.text)}`;
      if (!terms.every((t) => all.includes(t))) return [];
      const inTitle = terms.filter((t) => title.includes(t)).length;
      return [{ ...c, inTitle }];
    })
    .sort((a, b) => b.inTitle - a.inTitle || b.date.localeCompare(a.date) || a.title.localeCompare(b.title));
  const pages = Math.max(1, Math.ceil(matches.length / SEARCH_PAGE_SIZE));
  const page = Math.min(options.page, pages);
  const results = matches.slice((page - 1) * SEARCH_PAGE_SIZE, page * SEARCH_PAGE_SIZE).map(({ title, href, text }) => ({ title, href, excerpt: excerptOf(text, terms) }));
  return { results, total: matches.length, page, pages };
}
