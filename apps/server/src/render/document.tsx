import { Fragment, type CSSProperties, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { categoryHref, formatDate, getBlock, imageProps, LayoutView, localHref, pageCss, type CategoryRef, type RenderContext } from '@ologic/blocks';
import { createT, prefixed, SIDEBAR_WIDTH, type Content, type Lang, type Post, type Settings, type Side, type Theme } from '@ologic/shared';
import { MAX_QUERY, type SearchResults } from '../search';
import { brokenBlocks } from './broken';

interface DocumentArgs {
  settings: Settings;
  theme: Theme | null;
  ctx: RenderContext;
  header: Content | null;
  footer: Content | null;
  left?: Content | null;
  right?: Content | null;
  content: Content | null;
  children?: ReactNode;
  /** Mises en page affichées par `children`, pour leur CSS. */
  extra?: Pick<Content, 'layout' | 'css'>[];
  head: { title: string; description?: string; image?: string; noindex?: boolean; canonical?: string; type?: string;
    /** Flux de la page, en plus de celui du site. */
    feed?: { title: string; href: string };
    /** Données structurées pour les moteurs de recherche. */
    jsonLd?: object };
  notice?: string;
  /** Mention « Propulsé par OlogicWeb » de l'édition Community. */
  mention?: boolean;
  /** Reçoit les blocs qui n'ont pas pu être affichés. */
  log?: { error: (details: object, message: string) => void };
}

/** La page, sans les blocs en erreur s'il y en a : un seul bloc ne doit pas la faire tomber. */
export function renderDocument(args: DocumentArgs): string {
  try {
    return documentHtml(args);
  } catch (e) {
    const { header, footer, left = null, right = null, content, extra = [], ctx, log } = args;
    // Le cas normal ne paie rien : les blocs ne sont essayés un à un qu'après un échec.
    const broken = brokenBlocks([header, left, right, footer, content, ...extra].flatMap((c) => (c ? [c.layout] : [])), ctx);
    if (!broken.length) throw e;
    for (const { block, error } of broken) log?.error({ block: block.id, type: block.type, err: error }, 'Bloc non affiché');
    return documentHtml({ ...args, ctx: { ...ctx, omit: new Set(broken.map((b) => b.block)) } });
  }
}

const SIDE_LABELS = { left: ['Barre latérale gauche', 'Largeur de la barre gauche'], right: ['Barre latérale droite', 'Largeur de la barre droite'] } as const;

/** Une barre latérale. Son bouton et sa poignée restent cachés tant que le script du site n'est pas là. */
function Sidebar({ side, content, ctx }: { side: Side; content: Content; ctx: RenderContext }) {
  const t = createT(ctx.lang);
  const { width = SIDEBAR_WIDTH.initial, collapsed = false } = content.sidebar ?? {};
  const body = `ol-sidebar-${side}`;
  const [label, resize] = SIDE_LABELS[side];
  return (
    <aside className={`ol-sidebar ol-sidebar-${side}${collapsed ? ' ol-collapsed' : ''}`} data-side={side} style={{ '--ol-sidebar-width': `${width}px` } as CSSProperties} aria-label={t(label)}>
      <button type="button" className="ol-sidebar-toggle" aria-expanded={!collapsed} aria-controls={body} aria-label={t(label)} title={t(label)} />
      <div className="ol-sidebar-body" id={body}><LayoutView layout={content.layout} ctx={ctx} /></div>
      <div className="ol-sidebar-resizer" role="separator" aria-orientation="vertical" tabIndex={0} aria-label={t(resize)} aria-valuemin={SIDEBAR_WIDTH.min} aria-valuemax={SIDEBAR_WIDTH.max} aria-valuenow={width} />
    </aside>
  );
}

function documentHtml({ settings, theme, ctx, header, footer, left, right, content, children, extra = [], head, notice, mention }: DocumentArgs): string {
  const css = pageCss(theme, [header, left, right, footer, content, ...extra].filter((c) => c != null));
  const title = head.title === settings.siteName ? head.title : `${head.title} · ${settings.siteName}`;
  const absolute = (u: string) => (u.startsWith('/') && head.canonical ? new URL(u, head.canonical).href : u);
  const alternates = (ctx.alternates ?? []).filter((a) => a.exact);
  const main = <main id="contenu">{content && <LayoutView layout={content.layout} ctx={ctx} />}{children}</main>;
  return (
    '<!doctype html>' +
    renderToStaticMarkup(
      <html lang={settings.language}>
        <head>
          <meta charSet="utf-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1" />
          <title>{title}</title>
          {head.description && <meta name="description" content={head.description} />}
          {head.noindex && <meta name="robots" content="noindex" />}
          {head.canonical && <link rel="canonical" href={head.canonical} />}
          {head.canonical && alternates.length > 1 && alternates.map((a) => <link key={a.lang} rel="alternate" hrefLang={a.lang} href={absolute(a.href)} />)}
          <meta property="og:title" content={head.title} />
          <meta property="og:type" content={head.type ?? 'website'} />
          {head.description && <meta property="og:description" content={head.description} />}
          {head.image && <meta property="og:image" content={absolute(head.image)} />}
          {[{ title: settings.siteName, href: `${ctx.base}/rss.xml` }, ...(head.feed ? [head.feed] : [])].map((f) => <link key={f.href} rel="alternate" type="application/rss+xml" title={f.title} href={f.href} />)}
          {settings.favicon && <link rel="icon" href={settings.favicon} />}
          <style dangerouslySetInnerHTML={{ __html: css }} />
          {/* `<` est échappé : un texte saisi ne peut pas fermer la balise. */}
          {head.jsonLd && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(head.jsonLd).replace(/</g, '\\u003c') }} />}
          <script src="/assets/site.js" />
        </head>
        <body>
          <a className="ol-skip" href="#contenu">{createT(ctx.lang)('Aller au contenu')}</a>
          {notice && <p style={{ margin: 0, padding: '.5rem 1rem', background: '#ffe08a', color: '#222', textAlign: 'center' }}>{notice}</p>}
          {header && <header className="ol-site-header"><LayoutView layout={header.layout} ctx={ctx} /></header>}
          {left || right ? (
            <div className="ol-layout">
              {left && <Sidebar side="left" content={left} ctx={ctx} />}
              {main}
              {right && <Sidebar side="right" content={right} ctx={ctx} />}
            </div>
          ) : main}
          {footer && <footer className="ol-site-footer"><LayoutView layout={footer.layout} ctx={ctx} /></footer>}
          {mention && <p style={{ margin: 0, padding: '.75rem 1rem', fontSize: '.8rem', textAlign: 'center', opacity: 0.7 }}>{createT(ctx.lang)('Propulsé par OlogicWeb')}</p>}
        </body>
      </html>,
    )
  );
}

export function PostView({ post, ctx, children }: { post: Post; ctx: RenderContext; children?: ReactNode }) {
  const categories = ctx.categories.filter((c) => post.categories.includes(c._id));
  return (
    <article className="ol-post">
      <header>
        <h1>{post.title}</h1>
        <p>
          {[formatDate(post.publishedAt, ctx.language), post.author].filter(Boolean).join(' · ')}
          {categories.map((c, i) => <Fragment key={c._id}>{i ? ', ' : ' · '}<a href={localHref(ctx, categoryHref(c))}>{c.name}</a></Fragment>)}
        </p>
      </header>
      {post.cover && <img className="ol-cover" {...imageProps(ctx, post.cover, '(max-width: 46rem) 100vw, 46rem')} alt="" />}
      {post.layout.sections.some((s) => s.blocks.length) ? <LayoutView layout={post.layout} ctx={ctx} /> : <div className="ol-text" dangerouslySetInnerHTML={{ __html: post.html }} />}
      {children}
    </article>
  );
}

/** Articles d'une catégorie, sous-catégories comprises, présentés comme par le bloc Articles. */
export function CategoryView({ category, ctx }: { category: CategoryRef; ctx: RenderContext }) {
  const list = getBlock('articles')!;
  const parent = ctx.categories.find((c) => c._id === category.parentId);
  const subs = ctx.categories.filter((c) => c.parentId === category._id);
  return (
    <div className="ol-category">
      <header>
        {parent && <p><a href={localHref(ctx, categoryHref(parent))}>{parent.name}</a></p>}
        <h1>{category.name}</h1>
        {category.description && <p>{category.description}</p>}
        {subs.length > 0 && <ul className="ol-category-subs">{subs.map((c) => <li key={c._id}><a href={localHref(ctx, categoryHref(c))}>{c.name}</a></li>)}</ul>}
      </header>
      {list.render({ props: { ...(list.defaults as object), category: category._id, limit: 12, paginate: true }, ctx, blockId: 'categorie', rows: undefined })}
    </div>
  );
}

export function SearchView({ query, lang, base, found: { results, total, page, pages } }: { query: string; lang: Lang; base: string; found: SearchResults }) {
  const t = createT(lang);
  const link = (n: number) => `?${new URLSearchParams({ q: query, page: String(n) })}`;
  return (
    <article className="ol-post">
      <header><h1>{t('Recherche')}</h1></header>
      <form className="ol-search" method="get" action={prefixed(base, '/recherche')} role="search">
        <label className="ol-hp" htmlFor="q">{t('Rechercher sur le site')}</label>
        <input id="q" type="search" name="q" defaultValue={query} maxLength={MAX_QUERY} required />
        <button type="submit" className="ol-button ol-button-solid">{t('Rechercher')}</button>
      </form>
      {query && <p role="status">{total === 0 ? t('Aucun résultat pour « {query} ».', { query }) : total === 1 ? t('1 résultat pour « {query} »', { query }) : t('{total} résultats pour « {query} »', { total, query })}</p>}
      {results.length > 0 && (
        <ul className="ol-results">
          {results.map((r) => <li key={r.href}><h2><a href={r.href}>{r.title}</a></h2>{r.excerpt && <p>{r.excerpt}</p>}</li>)}
        </ul>
      )}
      {pages > 1 && (
        <nav className="ol-pagination" aria-label={t('Pages de résultats')}>
          {page > 1 && <a href={link(page - 1)} rel="prev">{t('Précédents')}</a>}
          <span>{page} / {pages}</span>
          {page < pages && <a href={link(page + 1)} rel="next">{t('Suivants')}</a>}
        </nav>
      )}
    </article>
  );
}

export const Message = ({ title, text, lang, base }: { title: string; text: string; lang: Lang; base: string }) => (
  <article className="ol-post"><h1>{title}</h1><p>{text}</p><p><a href={prefixed(base, '/')}>{createT(lang)('Retour à l\'accueil')}</a></p></article>
);
