import { Fragment, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { categoryHref, formatDate, getBlock, imageProps, LayoutView, pageCss, type CategoryRef, type RenderContext } from '@ologic/blocks';
import type { Content, Post, Settings, Theme } from '@ologic/shared';
import { MAX_QUERY, type SearchResults } from '../search';

interface DocumentArgs {
  settings: Settings;
  theme: Theme | null;
  ctx: RenderContext;
  header: Content | null;
  footer: Content | null;
  content: Content | null;
  children?: ReactNode;
  /** Mises en page affichées par `children`, pour leur CSS. */
  extra?: Pick<Content, 'layout' | 'css'>[];
  head: { title: string; description?: string; image?: string; noindex?: boolean; canonical?: string; type?: string };
  notice?: string;
}

export function renderDocument({ settings, theme, ctx, header, footer, content, children, extra = [], head, notice }: DocumentArgs): string {
  const css = pageCss(theme, [header, footer, content, ...extra].filter((c) => c !== null));
  const title = head.title === settings.siteName ? head.title : `${head.title} · ${settings.siteName}`;
  const absolute = (u: string) => (u.startsWith('/') && head.canonical ? new URL(u, head.canonical).href : u);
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
          <meta property="og:title" content={head.title} />
          <meta property="og:type" content={head.type ?? 'website'} />
          {head.description && <meta property="og:description" content={head.description} />}
          {head.image && <meta property="og:image" content={absolute(head.image)} />}
          {settings.favicon && <link rel="icon" href={settings.favicon} />}
          <style dangerouslySetInnerHTML={{ __html: css }} />
          <script src="/assets/site.js" />
        </head>
        <body>
          <a className="ol-skip" href="#contenu">Aller au contenu</a>
          {notice && <p style={{ margin: 0, padding: '.5rem 1rem', background: '#ffe08a', color: '#222', textAlign: 'center' }}>{notice}</p>}
          {header && <header className="ol-site-header"><LayoutView layout={header.layout} ctx={ctx} /></header>}
          <main id="contenu">{content && <LayoutView layout={content.layout} ctx={ctx} />}{children}</main>
          {footer && <footer className="ol-site-footer"><LayoutView layout={footer.layout} ctx={ctx} /></footer>}
        </body>
      </html>,
    )
  );
}

export function PostView({ post, ctx }: { post: Post; ctx: RenderContext }) {
  const categories = ctx.categories.filter((c) => post.categories.includes(c._id));
  return (
    <article className="ol-post">
      <header>
        <h1>{post.title}</h1>
        <p>
          {[formatDate(post.publishedAt, ctx.language), post.author].filter(Boolean).join(' · ')}
          {categories.map((c, i) => <Fragment key={c._id}>{i ? ', ' : ' · '}<a href={categoryHref(c)}>{c.name}</a></Fragment>)}
        </p>
      </header>
      {post.cover && <img className="ol-cover" {...imageProps(ctx, post.cover, '(max-width: 46rem) 100vw, 46rem')} alt="" />}
      {post.layout.sections.some((s) => s.blocks.length) ? <LayoutView layout={post.layout} ctx={ctx} /> : <div className="ol-text" dangerouslySetInnerHTML={{ __html: post.html }} />}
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
        {parent && <p><a href={categoryHref(parent)}>{parent.name}</a></p>}
        <h1>{category.name}</h1>
        {category.description && <p>{category.description}</p>}
        {subs.length > 0 && <ul className="ol-category-subs">{subs.map((c) => <li key={c._id}><a href={categoryHref(c)}>{c.name}</a></li>)}</ul>}
      </header>
      {list.render({ props: { ...(list.defaults as object), category: category._id, limit: 12, paginate: true }, ctx, blockId: 'categorie', rows: undefined })}
    </div>
  );
}

export function SearchView({ query, found: { results, total, page, pages } }: { query: string; found: SearchResults }) {
  const link = (n: number) => `?${new URLSearchParams({ q: query, page: String(n) })}`;
  return (
    <article className="ol-post">
      <header><h1>Recherche</h1></header>
      <form className="ol-search" method="get" action="/recherche" role="search">
        <label className="ol-hp" htmlFor="q">Rechercher sur le site</label>
        <input id="q" type="search" name="q" defaultValue={query} maxLength={MAX_QUERY} required />
        <button type="submit" className="ol-button ol-button-solid">Rechercher</button>
      </form>
      {query && <p role="status">{total === 0 ? `Aucun résultat pour « ${query} ».` : `${total} résultat${total > 1 ? 's' : ''} pour « ${query} »`}</p>}
      {results.length > 0 && (
        <ul className="ol-results">
          {results.map((r) => <li key={r.href}><h2><a href={r.href}>{r.title}</a></h2>{r.excerpt && <p>{r.excerpt}</p>}</li>)}
        </ul>
      )}
      {pages > 1 && (
        <nav className="ol-pagination" aria-label="Pages de résultats">
          {page > 1 && <a href={link(page - 1)} rel="prev">Précédents</a>}
          <span>{page} / {pages}</span>
          {page < pages && <a href={link(page + 1)} rel="next">Suivants</a>}
        </nav>
      )}
    </article>
  );
}

export const Message = ({ title, text }: { title: string; text: string }) => (
  <article className="ol-post"><h1>{title}</h1><p>{text}</p><p><a href="/">Retour à l'accueil</a></p></article>
);
