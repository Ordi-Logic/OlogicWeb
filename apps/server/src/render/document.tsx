import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { formatDate, imageProps, LayoutView, pageCss, type RenderContext } from '@ologic/blocks';
import type { Content, Post, Settings, Theme } from '@ologic/shared';

interface DocumentArgs {
  settings: Settings;
  theme: Theme | null;
  ctx: RenderContext;
  header: Content | null;
  footer: Content | null;
  content: Content | null;
  children?: ReactNode;
  head: { title: string; description?: string; image?: string; noindex?: boolean; canonical?: string; type?: string };
  notice?: string;
}

export function renderDocument({ settings, theme, ctx, header, footer, content, children, head, notice }: DocumentArgs): string {
  const css = pageCss(theme, [header, footer, content].filter((c) => c !== null));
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
  return (
    <article className="ol-post">
      <header>
        <h1>{post.title}</h1>
        <p>{[formatDate(post.publishedAt, ctx.language), post.author, post.category].filter(Boolean).join(' · ')}</p>
      </header>
      {post.cover && <img className="ol-cover" {...imageProps(ctx, post.cover, '(max-width: 46rem) 100vw, 46rem')} alt="" />}
      <div className="ol-text" dangerouslySetInnerHTML={{ __html: post.html }} />
    </article>
  );
}

export const Message = ({ title, text }: { title: string; text: string }) => (
  <article className="ol-post"><h1>{title}</h1><p>{text}</p><p><a href="/">Retour à l'accueil</a></p></article>
);
