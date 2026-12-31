// Vérification du site : liens internes, images et descriptions du contenu publié. Aucune requête sortante.
import type { FastifyInstance } from 'fastify';
import sanitizeHtml from 'sanitize-html';
import { expandLayout, getBlock, type RenderContext } from '@ologic/blocks';
import { secondLang, type Block, type BlockTemplate, type CheckIssue, type CheckReport, type Lang, type Layout, type MenuLeaf, type ResponsiveStyle, type Settings } from '@ologic/shared';
import { cleanPath, targetOf } from './redirects';
import { brokenBlocks } from './render/broken';
import { getSettings, siteContext } from './render/context';
import { onlinePosts } from './render/visibility';
import type { Store } from './store';

/** Libellés de lien ou de bouton, avec la propriété qui doit porter leur adresse. */
const BUTTONS: Record<string, [label: string, href: string][]> = {
  hero: [['buttonLabel', 'buttonHref'], ['button2Label', 'button2Href']],
  announcement: [['linkLabel', 'href']],
  cards: [['items.linkLabel', 'items.href']],
  goal: [['buttonLabel', 'buttonHref']],
  countdown: [['buttonLabel', 'buttonHref']],
};
/** Blocs dont les images portent un texte alternatif; ailleurs, elles sont décoratives. */
const DESCRIBED = new Set(['image', 'carousel']);

type Found = Pick<CheckIssue, 'kind' | 'detail' | 'block'>;
type Item = Record<string, unknown>;
const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

/** Dit si une adresse interne ou une image de la médiathèque répond encore. */
async function resolver(store: Store, settings: Settings) {
  const [pages, posts, categories, activities, polls, media, products] = await Promise.all([
    store.pages.find({ kind: 'page', published: { $ne: null } }, { projection: { slug: 1, lang: 1, translationOf: 1 } }).toArray(),
    store.posts.find(onlinePosts(settings), { projection: { slug: 1, lang: 1 } }).toArray(),
    store.categories.find({}, { projection: { slug: 1 } }).toArray(),
    store.activities.find({}, { projection: { _id: 1 } }).toArray(),
    store.polls.find({}, { projection: { _id: 1 } }).toArray(),
    store.media.find().toArray(),
    store.products.find({ status: 'published' }, { projection: { slug: 1 } }).toArray(),
  ]);
  const key = (lang: string | undefined | null, path: string) => `${lang ?? ''}:${path}`;
  const known = new Set<string>();
  for (const p of pages) {
    known.add(key(p.lang, `/${p.slug}`));
    if ((p.translationOf ?? p._id) === settings.homePageId) known.add(key(p.lang, '/'));
  }
  for (const p of posts) known.add(key(p.lang, `/articles/${p.slug}`));
  const second = secondLang(settings);
  for (const lang of ['', ...(second ? [second] : [])]) {
    for (const c of categories) known.add(key(lang, `/categories/${c.slug}`));
    for (const a of activities) known.add(key(lang, `/activite/${a._id}`));
    for (const p of polls) known.add(key(lang, `/sondages/${p._id}`));
    if (products.length) for (const path of ['/boutique', '/boutique/panier', ...products.map((p) => `/boutique/produit/${p.slug}`)]) known.add(key(lang, path));
  }
  const files = new Set(media.map((f) => String(f._id)));
  const file = (path: string) => /^\/media\/([^/]+)\//.exec(path)?.[1];

  return {
    pages: new Set(pages.map((p) => p._id)),
    categories: new Set(categories.map((c) => c._id)),
    /** Vrai aussi pour ce qui n'est pas vérifiable : adresse externe, ancre ou variable. */
    async link(href: string): Promise<boolean> {
      if (!/^\/(?!\/)/.test(href) || href.includes('{{')) return true;
      const path = cleanPath(href);
      const media = file(path);
      if (path.startsWith('/media/')) return media !== undefined && files.has(media);
      const prefix = second && (path === `/${second}` || path.startsWith(`/${second}/`)) ? second : '';
      const rest = (prefix ? path.slice(prefix.length + 1) : path) || '/';
      if (/^\/(admin|api|assets|recherche|espace-membre|robots\.txt$|sitemap\.xml$)(\/|$)/.test(rest) || known.has(key(prefix, rest))) return true;
      const redirect = await store.redirects.findOne({ _id: path });
      return Boolean(redirect && (await targetOf(store, redirect)));
    },
    image(src: string): boolean {
      const id = file(src.split(/[?#]/)[0]);
      return id === undefined || files.has(id);
    },
  };
}
type Resolver = Awaited<ReturnType<typeof resolver>>;

/** Liens et images d'un texte riche. */
function htmlRefs(html: string) {
  const refs = { links: [] as string[], images: [] as { src: string; alt: string }[] };
  sanitizeHtml(html, {
    allowedTags: false,
    allowedAttributes: false,
    allowVulnerableTags: true,
    transformTags: {
      '*': (tagName, attribs) => {
        if (tagName === 'a' && attribs.href) refs.links.push(attribs.href);
        if (tagName === 'img' && attribs.src) refs.images.push({ src: attribs.src, alt: attribs.alt ?? '' });
        return { tagName, attribs };
      },
    },
  });
  return refs;
}

/** Ce qu'un contenu cite : chaque problème est rendu une fois par bloc et par adresse. */
function collector(site: Resolver, ctx: RenderContext) {
  const found = new Map<string, Found>();
  const add = (kind: Found['kind'], detail: string, block?: string) => void found.set(`${kind}|${block}|${detail}`, { kind, detail, block });
  const link = async (value: unknown, block?: string) => {
    const href = text(value);
    if (href && !(await site.link(href))) add('link', href, block);
  };
  const image = (value: unknown, block?: string) => {
    const src = text(value);
    if (src && !site.image(src)) add('image', src, block);
  };
  const html = async (value: unknown, block?: string) => {
    const refs = htmlRefs(text(value));
    for (const href of refs.links) await link(href, block);
    for (const i of refs.images) {
      image(i.src, block);
      if (!i.alt.trim()) add('alt', i.src, block);
    }
  };
  const background = (style: ResponsiveStyle | undefined, block?: string) => Object.values(style ?? {}).forEach((s) => image(s?.backgroundImage, block));

  async function blockRefs(block: Block) {
    background(block.style, block.type);
    if (block.inner) return layout(block.inner);
    const def = getBlock(block.type);
    if (!def) return;
    const props: Item = { ...(def.defaults as Item), ...block.props };
    const bound = new Set(Object.keys(block.binding?.map ?? {}));
    // Les lignes d'une source remplacent la liste saisie.
    const replaced = Boolean(block.binding && def.bindsList);
    const list = (key: string) => (replaced ? [] : ((props[key] ?? []) as Item[]));
    for (const f of def.fields) {
      if ((f.when && props[f.when.key] !== f.when.is) || bound.has(f.key)) continue;
      if (f.kind === 'link') await link(props[f.key], block.type);
      else if (f.kind === 'image') image(props[f.key], block.type);
      else if (f.kind === 'richtext') await html(props[f.key], block.type);
      else if (f.kind === 'images') {
        for (const item of list(f.key)) {
          image(item.src, block.type);
          await link(item.href, block.type);
          if (DESCRIBED.has(block.type) && text(item.src) && !text(item.alt)) add('alt', text(item.src), block.type);
        }
      } else if (f.kind === 'items') {
        for (const item of list(f.key))
          for (const sub of f.fields) {
            if (sub.kind === 'link' || sub.kind === 'file') await link(item[sub.key], block.type);
            else if (sub.kind === 'image') image(item[sub.key], block.type);
            else if (sub.kind === 'richtext') await html(item[sub.key], block.type);
          }
      }
    }
    // Une activité choisie peut avoir été supprimée.
    if (block.type === 'activity' && props.choice === 'chosen' && text(props.activityId)) await link(`/activite/${text(props.activityId)}`, block.type);
    // Sans lien saisi, le bouton d'un compte à rebours mène à la prochaine activité.
    const linked = block.type === 'countdown' && (props.source === 'activity' || Boolean(props.href));
    for (const [label, href] of linked ? [] : (BUTTONS[block.type] ?? [])) {
      const [key, sub] = label.split('.');
      const pairs = sub ? list(key).map((item) => [item[sub], item[href.split('.')[1]]]) : bound.has(label) || bound.has(href) ? [] : [[props[label], props[href]]];
      for (const [name, to] of pairs) if (text(name) && !text(to)) add('button', text(name), block.type);
    }
  }
  async function layout({ sections }: Layout) {
    for (const s of sections) {
      background(s.style);
      for (const b of s.blocks) {
        try {
          await blockRefs(b);
        } catch {
          // Des réglages illisibles : le bloc est signalé ci-dessous.
          add('block', '', b.type);
        }
      }
    }
  }
  /** Les blocs que le site laisse vides, faute de pouvoir les afficher. */
  const display = (shown: Layout) => {
    for (const { block } of brokenBlocks([shown], ctx)) add('block', '', block.type);
  };
  return { add, link, image, html, layout, display, found: () => [...found.values()] };
}

export async function checkSite(store: Store): Promise<CheckReport> {
  const settings = await getSettings(store);
  const [site, pages, posts, menus, templates] = await Promise.all([
    resolver(store, settings),
    store.pages.find({ published: { $ne: null } }).toArray(),
    store.posts.find({ status: 'published' }).toArray(),
    store.menus.find().toArray(),
    store.blockTemplates.find().toArray(),
  ]);
  const second = secondLang(settings);
  // Un contexte par langue, pour essayer d'afficher les blocs comme sur le site.
  const contexts = new Map<Lang | undefined, RenderContext>([[undefined, await siteContext(store, settings, 'public')]]);
  if (second) contexts.set(second, await siteContext(store, settings, 'public', null, second));
  const issues: CheckIssue[] = [];
  let checked = 0;
  async function inspect(where: Pick<CheckIssue, 'type' | 'id' | 'title' | 'lang'>, fn: (c: ReturnType<typeof collector>) => Promise<unknown> | unknown) {
    const c = collector(site, contexts.get(where.lang) ?? contexts.get(undefined)!);
    await fn(c);
    checked++;
    issues.push(...c.found().map((f) => ({ ...where, ...f })));
  }
  const expand = (layout: Layout, lang: Lang | undefined) => expandLayout(layout, templates as BlockTemplate[], lang ?? settings.language);

  for (const page of pages) {
    const content = page.published!;
    await inspect({ type: 'page', id: page._id, title: content.title, lang: page.lang }, async (c) => {
      const shown = expand(content.layout, page.lang);
      c.display(shown);
      await c.layout(shown);
      c.image(content.seo?.image);
      const listed = page.kind === 'page' && !content.seo?.noindex && content.visibility !== 'members';
      // L'accueil reprend la description du site.
      if (listed && (page.translationOf ?? page._id) !== settings.homePageId && !content.seo?.description?.trim()) c.add('description', '');
    });
  }
  for (const post of posts)
    await inspect({ type: 'post', id: post._id, title: post.title, lang: post.lang }, async (c) => {
      c.image(post.cover);
      // Un article d'une version antérieure n'a que son texte.
      if (post.layout?.sections.length) {
        const shown = expand(post.layout, post.lang);
        c.display(shown);
        await c.layout(shown);
      } else await c.html(post.html);
    });
  for (const menu of menus)
    await inspect({ type: 'menu', id: menu._id, title: menu.name, lang: menu.lang }, async (c) => {
      type Node = MenuLeaf & { children?: Node[] };
      const walk = async (items: Node[]) => {
        for (const item of items) {
          if ((item.pageId && !site.pages.has(item.pageId)) || (item.categoryId && !site.categories.has(item.categoryId))) c.add('menu', item.label);
          else if (!item.pageId && !item.categoryId) await c.link(item.href);
          c.image(item.image);
          await walk(item.children ?? []);
        }
      };
      await walk(menu.items as Node[]);
    });
  await inspect({ type: 'settings', id: 'site', title: settings.siteName }, (c) => c.image(settings.favicon));
  return { issues, checked };
}

export function registerCheck(app: FastifyInstance, store: Store) {
  app.get('/api/check', { config: { access: 'lecture' } }, () => checkSite(store));
}
