// Ce qui se suit hors du site : calendrier des activités et flux RSS des articles.
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { calendar, dateVars, fillPost, vevent } from '@ologic/blocks';
import { dayIn, localActivity, localCategory, localSettings, prefixed, secondLang, type Post } from '@ologic/shared';
import { escapeHtml } from '../sanitize';
import type { Filter, Store } from '../store';
import { getSettings } from './context';
import { onlinePosts } from './visibility';

/** Les activités terminées restent ce nombre de jours dans le calendrier. */
const PAST_DAYS = 90;
const FEED_POSTS = 30;

/** Texte dans du XML : les caractères de contrôle y sont interdits. */
// eslint-disable-next-line no-control-regex
const xml = (s: string) => escapeHtml(s.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\uFFFE\uFFFF]/g, ''));

export function registerFeeds(app: FastifyInstance, store: Store, base: (req: FastifyRequest) => string) {
  /** Réglages, langue et adresses de la version du site demandée. */
  async function site(req: FastifyRequest) {
    const settings = await getSettings(store);
    const second = req.raw.olLang && req.raw.olLang === secondLang(settings) ? req.raw.olLang : null;
    const local = second ? localSettings(settings, second) : settings;
    return { settings, second, local, address: (path: string) => base(req) + prefixed(second ? `/${second}` : '', path) };
  }

  app.get('/calendrier.ics', async (req, reply) => {
    const { second, local, address } = await site(req);
    const since = dayIn(local.timeZone, new Date(Date.now() - PAST_DAYS * 86_400_000));
    const events = (await store.activities.find().sort({ date: 1 }).toArray())
      .filter((a) => !a.google?.removed && (a.endDate || a.date) >= since)
      .flatMap((a) => vevent(localActivity(a, second), { uid: a._id, stamp: a.updatedAt, // Sans fuseau réglé, celui du serveur (souvent UTC) décalerait les heures : elles restent locales.
        timeZone: local.timeZone || undefined, url: address(`/activite/${a._id}`) }));
    return reply.type('text/calendar; charset=utf-8').header('cache-control', 'no-cache').send(calendar(events, local.siteName));
  });

  /** Titre, lien, résumé et date seulement : le texte, qui peut avoir des parties réservées, reste sur le site. */
  async function rss(req: FastifyRequest, reply: FastifyReply, path: string, title: (siteName: string) => string, description: string, filter: Filter = {}) {
    const { settings, second, local, address } = await site(req);
    const posts = (await store.posts.find({ ...onlinePosts(settings), lang: second, ...filter }, { projection: { html: 0, layout: 0 } }).sort({ publishedAt: -1 }).limit(FEED_POSTS).toArray()) as Post[];
    const vars = { ...Object.fromEntries(local.variables.map((v) => [v.name, v.value])), ...dateVars(local.language, local.timeZone), site: local.siteName, visiteur: '' };
    const items = posts.map((p) => {
      const post = fillPost(p, vars);
      const link = xml(address(`/articles/${post.slug}`));
      return `<item><title>${xml(post.title)}</title><link>${link}</link><guid>${link}</guid>${post.excerpt ? `<description>${xml(post.excerpt)}</description>` : ''}${post.publishedAt ? `<pubDate>${new Date(post.publishedAt).toUTCString()}</pubDate>` : ''}</item>`;
    });
    const channel = `<title>${xml(title(local.siteName))}</title><link>${xml(address(path))}</link><description>${xml(description || local.siteName)}</description><language>${xml(local.language)}</language>`;
    return reply.type('application/rss+xml; charset=utf-8').header('cache-control', 'no-cache').send(`<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel>${channel}${items.join('')}</channel></rss>`);
  }

  app.get('/rss.xml', async (req, reply) => rss(req, reply, '/', (siteName) => siteName, (await site(req)).local.description));

  app.get<{ Params: { slug: string } }>('/categories/:slug/rss.xml', async (req, reply) => {
    const found = await store.categories.findOne({ slug: req.params.slug });
    if (!found) return reply.callNotFound();
    const category = localCategory(found, (await site(req)).second);
    // Comme sur sa page, une catégorie comprend les articles de ses sous-catégories.
    const ids = [found._id, ...(await store.categories.find({ parentId: found._id }).toArray()).map((c) => c._id)];
    return rss(req, reply, `/categories/${found.slug}`, (siteName) => `${category.name} · ${siteName}`, category.description, { categories: { $in: ids } });
  });
}
