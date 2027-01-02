import type { FastifyInstance } from 'fastify';
import { BSON } from 'mongodb';
import { z } from 'zod';
import { TRANSFER_COLLECTIONS, ZONE_KINDS, zSettings, type DataSource, type TransferCollection } from '@ologic/shared';
import { type Collection, type Doc, type Filter, type Store } from '../store';
import { HttpError, notFound } from '../errors';
import { keepSecrets, maskSource, normalize, typeLookup } from '../normalize';
import { translate } from '@ologic/shared';
import { headerLang } from '../i18n';

const { EJSON } = BSON;
const HIDDEN = new Set(['sessions', 'mail', 'google', 'license', 'shopPay', 'aiConfigs', 'aiUsage', 'aiChats']);
const READ_ONLY: Record<string, string> = {
  users: 'Utilisez la page Utilisateurs pour modifier les comptes',
  revisions: 'Les révisions ne sont pas modifiables',
  submissions: 'Les réponses se gèrent dans Formulaires',
  pollVotes: 'Les votes se gèrent dans Sondages',
  comments: 'Les commentaires se gèrent dans Commentaires',
  trash: 'Utilisez la page Corbeille',
  registrations: 'Les inscriptions se gèrent dans Activités',
  mailings: 'Les envois se gèrent dans Courriels',
  subscribers: 'Les abonnés se gèrent dans Courriels',
  mailOptOuts: 'Les désabonnements sont faits par les destinataires',
  redirects: 'Utilisez la page Redirections',
  missing: 'Utilisez la page Redirections',
  stats: 'Les statistiques ne sont pas modifiables',
  orders: 'Les commandes se gèrent dans Boutique',
  carts: 'Les paniers sont gérés par la boutique',
  shopStock: 'Le stock se gère dans Boutique',
  shopSettings: 'Utilisez les réglages de la Boutique',
  promos: 'Les codes promo se gèrent dans Boutique',
  'shopFiles.files': 'Les fichiers des clients se consultent dans les commandes',
  'shopFiles.chunks': 'Les fichiers des clients se consultent dans les commandes',
  'media.files': 'Utilisez la page Médias',
  'media.chunks': 'Utilisez la page Médias',
  'backups.files': 'Utilisez la page Import et export',
  'backups.chunks': 'Utilisez la page Import et export',
  'variants.files': 'Ces images réduites sont gérées par le CMS',
  'variants.chunks': 'Ces images réduites sont gérées par le CMS',
};
const NAME_RE = /^[A-Za-z][A-Za-z0-9_.-]{0,100}$/;
const PAGE_SIZE = 25;

/** Collections validées à l'écriture : celles de l'export, et les activités. */
const isManaged = (name: string): name is TransferCollection | 'activities' => name === 'activities' || (TRANSFER_COLLECTIONS as readonly string[]).includes(name);

/** Refuse l'exécution de code et les filtres qui permettraient de deviner un secret masqué. */
export function assertSafeFilter(value: unknown): void {
  if (value === null || typeof value !== 'object') return;
  for (const [k, v] of Object.entries(value)) {
    if (['$where', '$function', '$accumulator', '$expr', '$jsonSchema'].includes(k)) throw new HttpError(400, 'Opérateur non permis : {k}', undefined, { k });
    if (/passwordHash|^totp(\.|$)|^tokens?(\.|$)|^adminReset(\.|$)|^headers(\.|$)/.test(k)) throw new HttpError(400, 'Champ non consultable : {k}', undefined, { k });
    assertSafeFilter(v);
  }
}

export function registerBrowser(app: FastifyInstance, store: Store) {
  const admin = { config: { access: 'admin' as const }, bodyLimit: 16 * 1024 * 1024 };
  type Req = { Params: { name: string }; Querystring: Record<string, string | undefined>; Body: { doc?: string } };

  const open = (name: string, forWrite = false): Collection => {
    if (!NAME_RE.test(name) || name.startsWith('system.') || HIDDEN.has(name)) throw notFound('Collection');
    if (forWrite && READ_ONLY[name]) throw new HttpError(403, READ_ONLY[name]);
    return store.collection(name);
  };
  const mask = (name: string, doc: Doc): Doc => {
    if (name === 'users') return { ...doc, passwordHash: '(masqué)', ...(doc.totp ? { totp: '(masqué)' } : {}), ...(doc.token ? { token: '(masqué)' } : {}), ...(doc.adminReset ? { adminReset: '(masqué)' } : {}) };
    if (name === 'orders') return { ...doc, tokens: '(masqué)' };
    if ((name === 'registrations' || name === 'subscribers') && doc.token) return { ...doc, token: '(masqué)' };
    if (name === 'dataSources') return maskSource(doc as unknown as DataSource) as unknown as Doc;
    return doc;
  };
  const parse = (text: string | undefined, what: 'Identifiant' | 'Filtre' | 'Document'): Doc => {
    try {
      const v: unknown = EJSON.parse(text ?? '');
      if (v !== null && typeof v === 'object' && !Array.isArray(v)) return v as Doc;
    } catch {
      /* message commun ci-dessous */
    }
    throw new HttpError(400, '{what} : JSON invalide', undefined, (t) => ({ what: t(what) }));
  };
  const parseId = (text: string | undefined): Filter => ({ _id: parse(`{"_id":${text || 'x'}}`, 'Identifiant')._id });

  /** Les collections du CMS passent par la même validation que l'API. */
  const prepare = async (name: string, doc: Doc, prev: Doc | null): Promise<Doc> => {
    if (name === 'settings') return zSettings.parse(doc);
    if (!isManaged(name)) return doc;
    const next = await normalize(name, doc, typeLookup(store));
    if (name === 'dataSources') return keepSecrets(next as DataSource, prev as unknown as DataSource | null);
    if (name === 'pages' && prev) {
      if ('kind' in next && next.kind !== prev.kind) throw new HttpError(400, 'Le type d’une page ne peut pas changer');
      return { ...next, version: Number(prev.version) + 1 };
    }
    return next;
  };

  app.get('/api/db', admin, async (req) => {
    const names = (await store.listCollections()).filter((n) => !HIDDEN.has(n) && !n.startsWith('system.') && NAME_RE.test(n)).sort();
    return Promise.all(names.map(async (name) => ({ name, count: await store.collection(name).estimatedDocumentCount(), readOnly: READ_ONLY[name] ? translate(headerLang(req), READ_ONLY[name]) : null, managed: isManaged(name) || name === 'settings' })));
  });

  app.get<Req>('/api/db/:name', admin, async (req, reply) => {
    const col = open(req.params.name);
    const filter = req.query.filter?.trim() ? parse(req.query.filter, 'Filtre') : {};
    assertSafeFilter(filter);
    const page = Math.max(1, Math.floor(Number(req.query.page)) || 1);
    const projection = req.params.name.endsWith('.chunks') ? { data: 0 as const } : undefined;
    try {
      const [docs, total] = await Promise.all([
        col.find(filter, { projection, maxTimeMS: 5000 }).sort({ _id: 1 }).skip((page - 1) * PAGE_SIZE).limit(PAGE_SIZE).toArray(),
        col.countDocuments(filter, { maxTimeMS: 5000 }),
      ]);
      const text = EJSON.stringify({ total, pageSize: PAGE_SIZE, docs: docs.map((d) => mask(req.params.name, d)) }, { relaxed: true });
      return reply.type('application/json').send(text);
    } catch (e) {
      throw new HttpError(400, 'Requête refusée : {reason}', undefined, { reason: e instanceof Error ? e.message : '' });
    }
  });

  app.post<Req>('/api/db/:name', admin, async (req) => {
    const col = open(req.params.name, true);
    if (req.params.name === 'settings') throw new HttpError(400, 'Les réglages forment un document unique');
    const doc = await prepare(req.params.name, parse(req.body?.doc, 'Document'), null);
    if (ZONE_KINDS.some((kind) => doc.kind === kind)) throw new HttpError(400, 'Le site a déjà cette zone');
    await col.insertOne(doc);
    return { ok: true };
  });

  app.put<Req>('/api/db/:name', admin, async (req) => {
    const col = open(req.params.name, true);
    const id = parseId(req.query.id);
    const prev = await col.findOne(id);
    if (!prev) throw notFound('Document');
    const doc = await prepare(req.params.name, { ...parse(req.body?.doc, 'Document'), _id: prev._id }, prev);
    await col.replaceOne(id, doc);
    return { ok: true };
  });

  app.delete<Req>('/api/db/:name', admin, async (req) => {
    const { name } = z.object({ name: z.string() }).parse(req.params);
    const col = open(name, true);
    if (name === 'settings') throw new HttpError(400, 'Les réglages ne peuvent pas être supprimés');
    const id = parseId(req.query.id);
    const doc = await col.findOne(id);
    if (!doc) throw notFound('Document');
    const settings = await store.settings.findOne({ _id: 'site' });
    if ([settings?.homePageId, settings?.activeThemeId].includes(String(doc._id)) || (name === 'pages' && doc.kind !== 'page')) throw new HttpError(409, 'Ce document est utilisé par le site et ne peut pas être supprimé');
    await col.deleteOne(id);
    return { ok: true };
  });
}
