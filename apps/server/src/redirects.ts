// Anciennes adresses : redirections (automatiques ou saisies) et liste des adresses introuvables.
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { prefixed, secondLang, type Lang, type MissingItem, type RedirectItem } from '@ologic/shared';
import { HttpError, notFound } from './errors';
import { getSettings } from './render/context';
import { onlinePosts } from './render/visibility';
import type { RedirectDoc, Store } from './store';

type Target = NonNullable<RedirectDoc['ref']>['collection'];
const PATH_OF: Record<Target, (slug: string) => string> = { pages: (s) => `/${s}`, posts: (s) => `/articles/${s}`, categories: (s) => `/categories/${s}` };

const MAX_MISSING = 500;
const MAX_PATH = 300;
const LANG_PREFIX = /^\/(fr|en)(?=\/|$)/;
const RESERVED = /^\/(admin|api|assets|media)(\/|$)/i;
/** Demandes automatiques des navigateurs et des robots, sans intérêt pour qui cherche des liens brisés. */
const NOISE = /\/\.|^\/(wp-admin|wp-login\.php|favicon\.ico|apple-touch-icon)/i;

/** Forme sous laquelle une adresse est enregistrée : décodée, sans paramètres ni barre finale. */
export function cleanPath(url: string): string {
  let path = url.split(/[?#]/)[0];
  try {
    path = decodeURIComponent(path);
  } catch {
    /* Encodage invalide : l'adresse est gardée telle quelle. */
  }
  return path.replace(/\/+$/, '') || '/';
}

/** Retient l'ancienne adresse d'un contenu public dont l'adresse a changé. Les catégories existent dans les deux langues. */
export async function recordMove(store: Store, collection: Target, id: string, lang: Lang | undefined, before: string, after: string): Promise<void> {
  if (before === after) return;
  const second = collection === 'categories' ? secondLang(await getSettings(store)) : null;
  const prefixes = collection === 'categories' ? ['', ...(second ? [`/${second}`] : [])] : [lang ? `/${lang}` : ''];
  const createdAt = new Date().toISOString();
  for (const prefix of prefixes) {
    const from = prefixed(prefix, PATH_OF[collection](before));
    // Un contenu revenu à une ancienne adresse n'a plus à en être redirigé.
    await store.redirects.deleteOne({ _id: prefixed(prefix, PATH_OF[collection](after)), ref: { $exists: true } });
    await store.redirects.replaceOne({ _id: from }, { _id: from, ref: { collection, id }, createdAt }, { upsert: true });
    await store.missing.deleteOne({ _id: from });
  }
}

/** Adresse actuelle visée par une redirection; `null` si la cible n'est plus publiée. */
export async function targetOf(store: Store, { _id: from, to, ref }: RedirectDoc): Promise<string | null> {
  if (!ref) return to ?? null;
  const settings = await getSettings(store);
  let path: string | null = null;
  if (ref.collection === 'pages') {
    const page = await store.pages.findOne({ _id: ref.id, kind: 'page', published: { $ne: null } }, { projection: { slug: 1, translationOf: 1 } });
    if (page) path = (page.translationOf ?? page._id) === settings.homePageId ? '/' : PATH_OF.pages(page.slug);
  } else if (ref.collection === 'posts') {
    const post = await store.posts.findOne({ ...onlinePosts(settings), _id: ref.id }, { projection: { slug: 1 } });
    if (post) path = PATH_OF.posts(post.slug);
  } else {
    const category = await store.categories.findOne({ _id: ref.id }, { projection: { slug: 1 } });
    if (category) path = PATH_OF.categories(category.slug);
  }
  if (path === null) return null;
  const target = prefixed(LANG_PREFIX.exec(from)?.[0] ?? '', path);
  return target === from ? null : target;
}

/** Ajoute à la cible les paramètres de la demande, et encode ce qu'un en-tête ne peut pas porter. */
function location(target: string, url: string): string {
  const query = url.includes('?') ? url.slice(url.indexOf('?') + 1) : '';
  const [base, ...hash] = target.split('#');
  const full = (query ? `${base}${base.includes('?') ? '&' : '?'}${query}` : base) + (hash.length ? `#${hash.join('#')}` : '');
  return full.toWellFormed().replace(/[^\x21-\x7e]+/g, encodeURIComponent);
}

async function recordMissing(store: Store, path: string, referer: string | undefined) {
  if (path.length > MAX_PATH || RESERVED.test(path) || NOISE.test(path)) return;
  if (!(await store.missing.findOne({ _id: path }, { projection: { _id: 1 } })) && (await store.missing.countDocuments()) >= MAX_MISSING) return;
  const referrer = referer && URL.canParse(referer) ? new URL(referer).host : '';
  await store.missing.updateOne({ _id: path }, { $inc: { count: 1 }, $set: { lastAt: new Date().toISOString(), ...(referrer && { referrer }) } }, { upsert: true });
}

/** À appeler quand aucun contenu ne répond à l'adresse : redirige, ou note l'adresse et affiche la page 404. */
export function createMissingHandler(store: Store, send404: (req: FastifyRequest, reply: FastifyReply) => Promise<unknown>) {
  return async (req: FastifyRequest, reply: FastifyReply) => {
    const lang = req.raw.olLang;
    const path = prefixed(lang ? `/${lang}` : '', cleanPath(req.url));
    const found = await store.redirects.findOne({ _id: path });
    const target = found && (await targetOf(store, found));
    if (target) {
      // La cible porte déjà son préfixe de langue : `onSend` ne doit pas en ajouter un.
      delete req.raw.olLang;
      return reply.header('cache-control', 'no-cache').redirect(location(target, req.url), 301);
    }
    if (req.method === 'GET') await recordMissing(store, path, req.headers.referer).catch((e: unknown) => req.log.warn(e, 'Adresse introuvable non notée'));
    return send404(req, reply);
  };
}

const zFrom = z
  .string()
  .trim()
  .max(MAX_PATH)
  .regex(/^\/(?![/\\])[^?#\\]*$/, 'L’ancienne adresse commence par « / », sans paramètres')
  .transform(cleanPath)
  .refine((p) => p !== '/' && !RESERVED.test(p.replace(LANG_PREFIX, '')), 'Cette adresse ne peut pas être redirigée');
const zTo = z
  .string()
  .trim()
  .max(2000)
  .refine((v) => /^\/(?![/\\])[^\s\\]*$/.test(v) || (/^https?:\/\/[^\s\\]+$/i.test(v) && URL.canParse(v)), 'La destination commence par « / » ou par « https:// »');

export function registerRedirects(app: FastifyInstance, store: Store) {
  const admin = { config: { access: 'admin' as const } };

  app.get('/api/redirects', { config: { access: 'lecture' } }, async (): Promise<{ redirects: RedirectItem[]; missing: MissingItem[] }> => {
    const [redirects, missing] = await Promise.all([store.redirects.find().sort({ createdAt: -1 }).toArray(), store.missing.find().sort({ count: -1, lastAt: -1 }).limit(100).toArray()]);
    return {
      redirects: await Promise.all(redirects.map(async (r) => ({ from: r._id, to: await targetOf(store, r), auto: Boolean(r.ref), createdAt: r.createdAt }))),
      missing: missing.map((m) => ({ path: m._id, count: m.count, lastAt: m.lastAt, referrer: m.referrer ?? '' })),
    };
  });

  app.post('/api/redirects', admin, async (req) => {
    const { from, to } = z.object({ from: zFrom, to: zTo }).parse(req.body);
    // Suit les redirections saisies à partir de la destination : revenir au point de départ ferait tourner le navigateur en rond.
    for (let next: string | undefined = to, n = 0; next && n < 20; n++) {
      if (next.startsWith('/') && cleanPath(next) === from) throw new HttpError(400, 'Cette redirection tournerait en boucle');
      next = next.startsWith('/') ? (await store.redirects.findOne({ _id: cleanPath(next) }))?.to : undefined;
    }
    await store.redirects.replaceOne({ _id: from }, { _id: from, to, createdAt: new Date().toISOString() }, { upsert: true });
    await store.missing.deleteOne({ _id: from });
    return { ok: true };
  });

  app.delete<{ Querystring: { from?: string } }>('/api/redirects', admin, async (req) => {
    if (!(await store.redirects.deleteOne({ _id: String(req.query.from ?? '') })).deletedCount) throw notFound('Redirection');
    return { ok: true };
  });

  /** Sans `path`, vide la liste. */
  app.delete<{ Querystring: { path?: string } }>('/api/missing', admin, async (req) => {
    const { path } = req.query;
    await store.missing.deleteMany(path === undefined ? {} : { _id: String(path) });
    return { ok: true };
  });
}
