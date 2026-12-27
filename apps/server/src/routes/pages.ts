import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { dayIn, LANGS, newId, secondLang, slugify, type Lang, zBinding, zContent, zId, zSlug, type Page } from '@ologic/shared';
import type { DataService } from '../data/bindings';
import type { Store } from '../store';
import { numberedSlug, toTrash } from '../trash';
import { HttpError, notFound } from '../errors';
import { cleanContent } from '../normalize';
import { getSettings, getTheme, getZones, siteContext } from '../render/context';
import { cloneContent, findTemplate, siteBase } from '../templates';
import { normalize, typeLookup } from '../normalize';
import { translate } from '@ologic/shared';
import { headerLang } from '../i18n';
import { assertNoTranslation } from '../translations';
import { recordMove } from '../redirects';

const KEEP_REVISIONS = 50;
const zLangQuery = z.object({ lang: z.enum(LANGS).optional() });
type ById = { Params: { id: string } };

export async function freeSlug(store: Store, wanted: string, exceptId = '', lang: Lang | null = null): Promise<string> {
  const base = zSlug.safeParse(wanted).success ? wanted : `page-${slugify(wanted)}`.replace(/-+$/, '');
  return numberedSlug(store.pages, base, exceptId, lang);
}

export function registerPages(app: FastifyInstance, store: Store, data: DataService) {
  const read = { config: { access: 'lecture' as const } };
  const write = { config: { access: 'ecriture' as const }, bodyLimit: 8 * 1024 * 1024 };
  const find = async (id: string) => {
    const page = await store.pages.findOne({ _id: id });
    if (!page) throw notFound('Page');
    return page;
  };

  app.get('/api/pages', read, async () => {
    const pages = await store.pages.find({}, { projection: { 'draft.layout': 0, 'draft.css': 0, 'published.layout': 0, 'published.css': 0 } }).sort({ slug: 1 }).toArray();
    return pages.map((p) => ({ _id: p._id, lang: p.lang, translationOf: p.translationOf, kind: p.kind, slug: p.slug, title: p.draft.title, restricted: p.draft.visibility === 'members', published: p.published !== null, publishedAt: p.publishedAt, updatedAt: p.updatedAt, updatedBy: p.updatedBy, pending: p.published !== null && p.updatedAt > (p.publishedAt ?? '') }));
  });
  app.get<ById>('/api/pages/:id', read, (req) => find(req.params.id));

  app.post('/api/pages', write, async (req) => {
    const body = z.object({ title: z.string().trim().min(1, 'Titre requis').max(200), slug: z.string().max(200).default(''), templateId: z.string().default('modele-vierge'), copyOf: z.string().default('') }).parse(req.body);
    const source = body.copyOf ? (await find(body.copyOf)).draft : (await findTemplate(store, body.templateId)).content;
    // Un modèle fourni peut dépendre du formulaire de départ, supprimé entre-temps.
    for (const f of siteBase().data.forms ?? [])
      if (JSON.stringify(source).includes(`"formId":"${String(f._id)}"`)) await store.forms.updateOne({ _id: String(f._id) }, { $setOnInsert: await normalize('forms', f, typeLookup(store)) }, { upsert: true });
    if (body.slug) {
      zSlug.parse(body.slug);
      if (await store.pages.findOne({ slug: body.slug, lang: null })) throw new HttpError(409, 'Cette adresse est déjà utilisée par une autre page');
    }
    const now = new Date().toISOString();
    const page: Page = {
      _id: newId(), kind: 'page', slug: body.slug || (await freeSlug(store, slugify(body.title) || 'page')),
      draft: { ...cloneContent(source), title: body.title }, published: null, publishedAt: null, version: 1, updatedBy: req.user!.name, createdAt: now, updatedAt: now,
    };
    await store.pages.insertOne(page);
    return page;
  });

  /** Écrit seulement si personne n'a modifié la page depuis `version`. */
  async function update(id: string, version: number, set: Partial<Page>): Promise<Page> {
    const next = await store.pages.findOneAndUpdate({ _id: id, version }, { $set: { ...set }, $inc: { version: 1 } }, { returnDocument: 'after' });
    if (next) return next;
    const current = await find(id);
    throw new HttpError(409, 'Cette page a été modifiée par {by} depuis son ouverture', { version: current.version }, (t) => ({ by: current.updatedBy || t('un autre utilisateur') }));
  }
  const zVersion = z.object({ version: z.number().int() });

  app.put<ById>('/api/pages/:id', write, async (req) => {
    const body = zVersion.extend({ slug: zSlug, draft: zContent }).parse(req.body);
    const page = await find(req.params.id);
    const slug = page.kind === 'page' ? body.slug : page.slug;
    if (await store.pages.findOne({ slug, lang: page.lang ?? null, _id: { $ne: page._id } })) throw new HttpError(409, 'Cette adresse est déjà utilisée par une autre page');
    const next = await update(page._id, body.version, { slug, draft: cleanContent(body.draft), updatedAt: new Date().toISOString(), updatedBy: req.user!.name });
    if (page.kind === 'page' && page.published) await recordMove(store, 'pages', page._id, page.lang, page.slug, slug);
    return next;
  });

  app.post<ById>('/api/pages/:id/publish', write, async (req) => {
    const { version } = zVersion.parse(req.body);
    const page = await find(req.params.id);
    const now = new Date().toISOString();
    const next = await update(page._id, version, { published: page.draft, publishedAt: now, updatedAt: now, updatedBy: req.user!.name });
    await store.revisions.insertOne({ _id: newId(), pageId: page._id, content: page.draft, publishedAt: now, by: req.user!.name });
    const old = await store.revisions.find({ pageId: page._id }, { projection: { _id: 1 } }).sort({ publishedAt: -1 }).skip(KEEP_REVISIONS).toArray();
    if (old.length) await store.revisions.deleteMany({ _id: { $in: old.map((r) => r._id) } });
    return next;
  });

  app.post<ById>('/api/pages/:id/unpublish', write, async (req) => {
    const { version } = zVersion.parse(req.body);
    return update(req.params.id, version, { published: null, publishedAt: null, updatedBy: req.user!.name });
  });

  app.get<ById>('/api/pages/:id/revisions', read, (req) => store.revisions.find({ pageId: req.params.id }, { projection: { content: 0 } }).sort({ publishedAt: -1 }).toArray());

  app.post<{ Params: { id: string; rev: string } }>('/api/pages/:id/restore/:rev', write, async (req) => {
    const { version } = zVersion.parse(req.body);
    const rev = await store.revisions.findOne({ _id: req.params.rev, pageId: req.params.id });
    if (!rev) throw notFound('Révision');
    return update(req.params.id, version, { draft: rev.content, updatedAt: new Date().toISOString(), updatedBy: req.user!.name });
  });

  app.delete<ById>('/api/pages/:id', write, async (req) => {
    const page = await find(req.params.id);
    if (page.kind !== 'page') throw new HttpError(409, "L'en-tête et le pied de page ne peuvent pas être supprimés");
    if ((await getSettings(store)).homePageId === page._id) throw new HttpError(409, "Cette page est la page d'accueil. Choisissez-en une autre dans les réglages avant de la supprimer.");
    await assertNoTranslation(store, 'pages', page._id);
    // Les versions restent : la corbeille les efface en même temps que la page.
    await toTrash(store, { collection: 'pages', doc: page }, req.user!.name);
    await store.pages.deleteOne({ _id: page._id });
    return { ok: true };
  });

  /* ---------- Contexte de l'éditeur ---------- */
  app.get('/api/editor/context', read, async (req) => {
    const settings = await getSettings(store);
    const asked = zLangQuery.parse(req.query).lang;
    const second = asked && asked === secondLang(settings) ? asked : null;
    const [ctx, theme, zones] = await Promise.all([siteContext(store, settings, 'edit', req.user, second ?? undefined), getTheme(store, settings), getZones(store, second)]);
    return { ctx, theme, header: zones.header?.published ?? null, footer: zones.footer?.published ?? null };
  });
  app.post('/api/editor/data', { config: { access: 'lecture' }, bodyLimit: 1024 * 1024 }, async (req) => {
    const { blocks, lang } = z.object({ lang: z.enum(LANGS).optional(), blocks: z.array(z.object({ id: zId, type: z.string(), binding: zBinding.nullable(), props: z.record(z.string(), z.unknown()).optional() })).max(500) }).parse(req.body);
    const errors: Record<string, string> = {};
    const { timeZone } = await getSettings(store);
    return { data: await data.resolveAll(blocks, (id, message) => (errors[id] = translate(headerLang(req), message)), lang, dayIn(timeZone)), errors };
  });
}
