import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { allBlocks, mainLang, type Lang, newId, slugify, GOOGLE_FIELDS, type Activity, zMenu, zSettings, type Category, type DataSource, type Layout, type Role, type Poll, type Product, type ProFeature, ANY_MODULE } from '@ologic/shared';
import type { DataService } from '../data/bindings';
import type { Store } from '../store';
import { toCsv } from '../csv';
import { HttpError, notFound } from '../errors';
import type { Activities } from '../activities';
import { proRequired, type License } from '../license';
import { assertVotedQuestionsKept } from '../polls';
import { keepSecrets, maskSource, normalize, typeLookup, type Docs } from '../normalize';
import { getSettings } from '../render/context';
import { toTrash } from '../trash';
import { builtinTemplates, builtinThemes } from '../templates';
import { createT, type T } from '@ologic/shared';
import { headerLang } from '../i18n';
import { assertNoTranslation, hasTranslations, isLinked } from '../translations';
import { recordMove } from '../redirects';
import { keepPostRevision, listRevisions } from '../revisions';

type Resource = Exclude<keyof Docs, 'pages'>;
interface Options<C extends Resource> {
  write: Role;
  read?: Role | readonly Role[];
  /** Fonction Pro exigée pour écrire. */
  feature?: ProFeature;
  sort?: Record<string, 1 | -1>;
  /** Transformation avant écriture; `prev` est null à la création. */
  before?: (next: Docs[C], prev: Docs[C] | null, userName: string) => Promise<Docs[C]> | Docs[C];
  beforeDelete?: (id: string, userName: string) => Promise<void>;
  /** Après une création enregistrée. */
  created?: (doc: Docs[C], userName: string) => Promise<void>;
  /** Après une modification enregistrée. */
  after?: (next: Docs[C], prev: Docs[C], userName: string) => Promise<void>;
  view?: (doc: Docs[C]) => Docs[C];
  /** Valeurs par défaut calculées à la création. */
  fill?: (body: Record<string, unknown>) => Record<string, unknown>;
}

/** La langue et l'original d'une traduction sont fixés à sa création, par `/api/translate`. */
function keepLink(name: string, doc: object, prev: object | null) {
  if (!isLinked(name)) return;
  const next = doc as { lang?: Lang; translationOf?: string };
  const { lang, translationOf } = (prev ?? {}) as typeof next;
  delete next.lang;
  delete next.translationOf;
  if (lang) Object.assign(next, { lang, translationOf });
}

/** Refuse d'écraser ce qui a changé depuis son ouverture. Un client qui n'envoie pas `updatedAt` n'est pas contrôlé. */
const stale = (updatedAt: unknown) => new HttpError(409, 'Ce contenu a été modifié depuis son ouverture', { updatedAt });
function sentStamp(body: Record<string, unknown> | undefined, prev: object): string | undefined {
  const sent = body?.updatedAt;
  if (typeof sent !== 'string') return undefined;
  const current = (prev as { updatedAt?: string }).updatedAt;
  if (current !== undefined && sent !== current) throw stale(current);
  return current;
}

export function registerResources(app: FastifyInstance, store: Store, data: DataService, activities: Activities, license: Pick<License, 'has'>) {
  const lookup = typeLookup(store);

  function resource<C extends Resource>(name: C, o: Options<C>) {
    const col = store.collection<{ _id: string }>(name);
    const view = (d: unknown) => (o.view ? o.view(d as Docs[C]) : (d as Docs[C]));
    const read = { config: { access: o.read ?? ('lecture' as const) } };
    const write = { config: { access: o.write, feature: o.feature }, bodyLimit: 4 * 1024 * 1024 };
    const url = `/api/${name}`;

    app.get(url, read, async () => (await col.find().sort(o.sort ?? { name: 1 }).toArray()).map(view));
    app.get<{ Params: { id: string } }>(`${url}/:id`, read, async (req) => {
      const doc = await col.findOne({ _id: req.params.id });
      if (!doc) throw notFound();
      return view(doc);
    });
    app.post<{ Body: Record<string, unknown> }>(url, write, async (req) => {
      const now = new Date().toISOString();
      const doc = await normalize(name, { ...o.fill?.(req.body ?? {}), ...req.body, _id: newId(), createdAt: now, updatedAt: now }, lookup);
      keepLink(name, doc, null);
      const ready = o.before ? await o.before(doc, null, req.user!.name) : doc;
      await col.insertOne(ready);
      await o.created?.(ready, req.user!.name);
      return view(ready);
    });
    app.put<{ Params: { id: string }; Body: Record<string, unknown> }>(`${url}/:id`, write, async (req) => {
      const prev = (await col.findOne({ _id: req.params.id })) as Docs[C] | null;
      if (!prev) throw notFound();
      const stamp = sentStamp(req.body, prev);
      const doc = await normalize(name, { ...req.body, _id: prev._id, createdAt: prev.createdAt, updatedAt: new Date().toISOString() }, lookup);
      keepLink(name, doc, prev);
      const ready = o.before ? await o.before(doc, prev, req.user!.name) : doc;
      // La date dans le filtre départage deux enregistrements simultanés.
      const { matchedCount } = await col.replaceOne(stamp ? { _id: prev._id, updatedAt: stamp } : { _id: prev._id }, ready);
      if (stamp && !matchedCount) throw stale((await col.findOne({ _id: prev._id }) as { updatedAt?: string } | null)?.updatedAt);
      await o.after?.(ready, prev, req.user!.name);
      return view(ready);
    });
    app.delete<{ Params: { id: string } }>(`${url}/:id`, write, async (req) => {
      if (isLinked(name)) await assertNoTranslation(store, name, req.params.id);
      await o.beforeDelete?.(req.params.id, req.user!.name);
      if (!(await col.deleteOne({ _id: req.params.id })).deletedCount) throw notFound();
      return { ok: true };
    });
  }

  resource('themes', {
    write: 'admin',
    beforeDelete: async (id) => {
      if ((await getSettings(store)).activeThemeId === id) throw new HttpError(409, 'Ce thème est utilisé par le site. Activez-en un autre avant de le supprimer.');
    },
  });
  // Thèmes fournis avec OlogicWeb : un site n'en reçoit une copie, modifiable, qu'à la demande.
  app.get('/api/theme-library', { config: { access: 'lecture' } }, async () => builtinThemes);
  app.post<{ Params: { id: string } }>('/api/theme-library/:id', { config: { access: 'admin' } }, async (req) => {
    const theme = (await builtinThemes).find((t) => t._id === req.params.id);
    if (!theme) throw notFound();
    const now = new Date().toISOString();
    // Un thème déjà présent, peut-être modifié, est conservé tel quel.
    await store.themes.updateOne({ _id: theme._id }, { $setOnInsert: { ...theme, createdAt: now, updatedAt: now } }, { upsert: true });
    return store.themes.findOne({ _id: theme._id });
  });
  resource('menus', { write: 'web', view: (m) => zMenu.parse(m) });
  resource('categories', {
    write: 'web',
    fill: (body) => ({ slug: slugify(String(body.name ?? '')) || `categorie-${newId().slice(1, 7)}` }),
    before: async (next: Category) => {
      if (!next.parentId) return next;
      const parent = await store.categories.findOne({ _id: next.parentId });
      if (next.parentId === next._id || !parent) throw new HttpError(400, "La catégorie parente n'existe pas");
      if (parent.parentId || (await store.categories.findOne({ parentId: next._id }))) throw new HttpError(400, 'Les catégories ont deux niveaux au plus');
      return next;
    },
    after: (next: Category, prev: Category) => recordMove(store, 'categories', next._id, undefined, prev.slug, next.slug),
    // Les articles perdent la catégorie, et ses sous-catégories deviennent des catégories principales.
    beforeDelete: async (id) => {
      for (const p of await store.posts.find({ categories: id }).toArray()) await store.posts.updateOne({ _id: p._id }, { $set: { categories: p.categories.filter((c) => c !== id) } });
      for (const c of await store.categories.find({ parentId: id }).toArray()) await store.categories.updateOne({ _id: c._id }, { $set: { parentId: '' } });
    },
  });
  resource('forms', {
    write: 'web',
    beforeDelete: async (id) => void (await store.submissions.deleteMany({ formId: id })),
  });
  resource('polls', {
    write: 'web',
    before: async (next: Poll, prev) => {
      if (prev) await assertVotedQuestionsKept(store, prev, next);
      return next;
    },
    beforeDelete: async (id) => void (await store.pollVotes.deleteMany({ pollId: id })),
  });
  resource('activities', {
    write: 'activites',
    read: ['lecture', 'activites'],
    sort: { date: -1 },
    // Ce que Google Agenda détermine ne change que par la synchronisation.
    before: async (next: Activity, prev) => {
      // Sans le Pro, ce qui existe se garde ou se retire, mais ne s'ajoute pas.
      if (!license.has('activities-pro')) {
        const added = (next.fields?.length && JSON.stringify(next.fields) !== JSON.stringify(prev?.fields))
          || (next.maxPersons > 1 && next.maxPersons !== prev?.maxPersons)
          || (next.reminderDays > 0 && next.reminderDays !== prev?.reminderDays);
        if (added) throw proRequired();
      }
      if (!prev?.google) {
        delete next.google;
        return next;
      }
      return { ...next, google: prev.google, ...Object.fromEntries(GOOGLE_FIELDS.map((k) => [k, prev[k]])) } as Activity;
    },
    // Des places ajoutées profitent à la liste d'attente.
    after: (next) => activities.fill(next._id),
    beforeDelete: async (id) => void (await store.registrations.deleteMany({ activityId: id })),
  });
  resource('products', {
    write: 'boutique',
    read: ['lecture', 'boutique'],
    feature: 'shop',
    fill: (body) => ({ slug: slugify(String(body.name ?? '')) || `produit-${newId().slice(1, 7)}` }),
    before: async (input: Product, prev) => {
      // Un don est un montant et rien d'autre : ni taxes, ni stock, ni livraison.
      const next: Product = input.kind === 'don' ? { ...input, price: 0, cost: 0, variants: [], trackStock: false, taxable: false, shippable: false, handout: false } : input;
      const taken = (slug: string) => store.products.findOne({ slug, _id: { $ne: next._id } });
      if (prev) {
        if (next.slug !== prev.slug && (await taken(next.slug))) throw new HttpError(409, 'Cette adresse est déjà utilisée par un autre produit');
        return next;
      }
      // Deux « Nouveau produit » de suite ont le même nom : l'adresse reçoit un numéro.
      let slug = next.slug;
      for (let n = 2; await taken(slug); n++) slug = `${next.slug.slice(0, 190)}-${n}`;
      return { ...next, slug };
    },
    beforeDelete: async (id) => {
      for (const s of await store.shopStock.find().toArray()) if (s._id.startsWith(`${id}_`)) await store.shopStock.deleteOne({ _id: s._id });
    },
  });
  resource('templates', { write: 'web' });
  resource('blockTemplates', {
    write: 'web',
    // Les blocs qui suivent le modèle disparaîtraient avec lui; ceux qui sont figés gardent leur copie.
    beforeDelete: async (id) => {
      const uses = (layout: Layout) => allBlocks(layout).some((b) => b.type === 'modele' && b.props.templateId === id && !b.props.frozen);
      const [pages, posts, templates, trash] = await Promise.all([store.pages.find().toArray(), store.posts.find().toArray(), store.templates.find().toArray(), store.trash.find().toArray()]);
      const where = [
        // Un élément restauré doit retrouver ses blocs.
        ...trash.filter((t) => (t.collection === 'pages' ? uses(t.doc.draft.layout) : uses(t.doc.layout))).map((t) => ['« {name} » (corbeille)', t.collection === 'pages' ? t.doc.draft.title : t.doc.title] as const),
        ...pages.filter((p) => uses(p.draft.layout) || (p.published && uses(p.published.layout))).map((p) => ['page « {name} »', p.draft.title] as const),
        ...posts.filter((p) => uses(p.layout)).map((p) => ['article « {name} »', p.title] as const),
        ...templates.filter((t) => uses(t.content.layout)).map((t) => ['modèle de page « {name} »', t.name] as const),
      ];
      const list = (t: T) => where.slice(0, 5).map(([key, name]) => t(key, { name })).join(', ') + (where.length > 5 ? t(' et {n} autres', { n: where.length - 5 }) : '');
      if (where.length) throw new HttpError(409, 'Ce bloc modèle est utilisé : {where}. Retirez-le d’abord.', undefined, (t) => ({ where: list(t) }));
    },
  });
  resource('contentTypes', {
    write: 'admin',
    beforeDelete: async (id) => void (await store.entries.deleteMany({ typeId: id })),
  });
  resource('entries', { write: 'web', sort: { createdAt: -1 } });
  resource('dataSources', { write: 'admin', view: maskSource, before: (next: DataSource, prev) => keepSecrets(next, prev) });
  resource('posts', {
    write: 'web',
    sort: { createdAt: -1 },
    beforeDelete: async (id, userName) => {
      const post = await store.posts.findOne({ _id: id });
      if (post) await toTrash(store, { collection: 'posts', doc: post }, userName);
    },
    created: (post, userName) => keepPostRevision(store, post, null, userName),
    after: async (next, prev, userName) => {
      if (prev.status === 'published') await recordMove(store, 'posts', next._id, prev.lang, prev.slug, next.slug);
      await keepPostRevision(store, next, prev, userName);
    },
    before: (next, prev, userName) => {
      const now = new Date().toISOString();
      // Un article programmé est daté du jour de sa mise en ligne, sauf date saisie.
      const since = next.startDate > now.slice(0, 10) ? `${next.startDate}T12:00:00.000Z` : now;
      return { ...next, category: undefined, author: next.author || prev?.author || userName, publishedAt: next.publishedAt ?? (next.status === 'published' ? since : null) };
    },
  });

  app.get<{ Params: { id: string } }>('/api/posts/:id/revisions', { config: { access: 'lecture' } }, (req) => listRevisions(store, req.params.id));
  app.get<{ Params: { id: string; rev: string } }>('/api/posts/:id/revisions/:rev', { config: { access: 'lecture' } }, async (req) => {
    const rev = await store.revisions.findOne({ _id: req.params.rev, pageId: req.params.id });
    if (!rev) throw notFound('Révision');
    return rev.content;
  });

  app.get('/api/templates/builtin', { config: { access: 'lecture' } }, () => builtinTemplates);

  /* ---------- Réglages ---------- */
  app.get('/api/settings', { config: { access: ANY_MODULE } }, () => getSettings(store));
  app.put<{ Body: Record<string, unknown> }>('/api/settings', { config: { access: 'admin' } }, async (req) => {
    const prev = await getSettings(store);
    sentStamp(req.body, prev);
    const next = zSettings.parse({ ...prev, ...req.body, _id: 'site', updatedAt: new Date().toISOString() });
    if (next.homePageId && !(await store.pages.findOne({ _id: next.homePageId, kind: 'page', lang: null }))) throw new HttpError(400, "La page d'accueil choisie n'existe pas");
    // Les traductions sont rangées par langue : la principale ne peut pas devenir la leur.
    if (mainLang(await getSettings(store)) !== mainLang(next) && (await hasTranslations(store))) throw new HttpError(409, 'Supprimez les traductions avant de changer la langue principale du site');
    if (next.activeThemeId && !(await store.themes.findOne({ _id: next.activeThemeId }))) throw new HttpError(400, "Le thème choisi n'existe pas");
    await store.settings.replaceOne({ _id: 'site' }, next, { upsert: true });
    return next;
  });

  /* ---------- Réponses de formulaires ---------- */
  app.get<{ Params: { id: string }; Querystring: { page?: string } }>('/api/forms/:id/submissions', { config: { access: 'web' } }, async (req) => {
    const page = Math.max(1, Math.floor(Number(req.query.page)) || 1);
    const [items, total] = await Promise.all([
      store.submissions.find({ formId: req.params.id }).sort({ createdAt: -1 }).skip((page - 1) * 50).limit(50).toArray(),
      store.submissions.countDocuments({ formId: req.params.id }),
    ]);
    return { items, total, pageSize: 50 };
  });
  app.get<{ Params: { id: string } }>('/api/forms/:id/submissions.csv', { config: { access: 'web' } }, async (req, reply) => {
    const form = await store.forms.findOne({ _id: req.params.id });
    if (!form) throw notFound('Formulaire');
    const t = createT(headerLang(req));
    const rows: unknown[][] = [[t('Date'), t('Page'), ...form.fields.map((f) => f.label)]];
    for await (const s of store.submissions.find({ formId: form._id }).sort({ createdAt: -1 })) rows.push([s.createdAt, s.page, ...form.fields.map((f) => s.values[f.name])]);
    return reply.type('text/csv; charset=utf-8').header('content-disposition', 'attachment; filename="reponses.csv"').send(toCsv(rows, t));
  });
  app.delete<{ Params: { id: string } }>('/api/submissions/:id', { config: { access: 'web' } }, async (req) => {
    if (!(await store.submissions.deleteOne({ _id: req.params.id })).deletedCount) throw notFound('Réponse');
    return { ok: true };
  });

  /* ---------- Sources de données ---------- */
  app.post<{ Body: Record<string, unknown> }>('/api/data/test', { config: { access: 'admin' } }, async (req) => {
    const next = await normalize('dataSources', { name: 'Essai', ...req.body, _id: typeof req.body?._id === 'string' ? req.body._id : newId() }, lookup);
    const source = keepSecrets(next, await store.dataSources.findOne({ _id: next._id }));
    try {
      return await data.test(source);
    } catch (e) {
      if (e instanceof HttpError) throw e;
      throw new HttpError(502, e instanceof Error ? e.message : 'Échec de la requête');
    }
  });
  app.get<{ Params: { id: string } }>('/api/data/fields/:id', { config: { access: 'lecture' } }, async (req) => {
    const { id } = z.object({ id: z.string() }).parse(req.params);
    try {
      return await data.apiFields(id);
    } catch (e) {
      if (e instanceof HttpError) throw e;
      throw new HttpError(502, e instanceof Error ? e.message : 'Échec de la requête');
    }
  });
}
