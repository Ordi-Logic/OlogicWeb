import { isDeepStrictEqual } from 'node:util';
import { FORMAT, FORMAT_VERSION, newId, TRANSFER_COLLECTIONS, zExport, zId, zSettings, type ContentType, type DataSource, type ExportFile, type ImportPreview, type Lang, type Page, type Settings, type TransferCollection } from '@ologic/shared';
import type { Filter, Store } from '../store';
import { HttpError, notFound } from '../errors';
import { keepSecrets, maskSource, normalize } from '../normalize';
import { getSettings } from '../render/context';
import { freeSlug } from '../routes/pages';
import { upgradeData } from '../upgrade';
import { isLinked } from '../translations';
import { readFile, saveMedia, sniffFile } from '../routes/media';

type AnyDoc = { _id: string } & Record<string, unknown>;
const KEEP_BACKUPS = 20;
/** Les médias voyagent en base64 dans le fichier : au-delà, il dépasserait ce que l'import accepte. */
const MAX_EXPORT_MEDIA = 200 * 1024 * 1024;
const col = (store: Store, name: TransferCollection) => store.collection<AnyDoc>(name);

async function docsOf(store: Store, name: TransferCollection, filter: Filter = {}): Promise<AnyDoc[]> {
  const docs = await col(store, name).find(filter).sort({ _id: 1 }).toArray();
  return name === 'dataSources' ? docs.map((d) => maskSource(d as unknown as DataSource) as unknown as AnyDoc) : docs;
}

/** Les documents demandés et leurs traductions. */
const withTranslations = (ids: string[]): Filter => ({ $or: [{ _id: { $in: ids } }, { translationOf: { $in: ids } }] });

/** Export JSON. Utilisateurs, sessions, réponses de formulaires et jetons d'API n'y figurent jamais. */
export async function exportData(store: Store, scope: 'site' | TransferCollection, id: string | undefined, withMedia: boolean): Promise<ExportFile> {
  const data: Record<string, unknown> = {};
  if (scope === 'site') {
    data.settings = await getSettings(store);
    for (const c of TRANSFER_COLLECTIONS) data[c] = await docsOf(store, c);
  } else {
    const docs = await docsOf(store, scope, id ? withTranslations([id]) : {});
    if (id && !docs.length) throw notFound();
    // Une traduction exportée seule emporte son original.
    const original = docs.length === 1 ? docs[0].translationOf : undefined;
    if (id && typeof original === 'string') docs.push(...(await docsOf(store, scope, { _id: original })));
    data[scope] = docs;
    if (scope === 'contentTypes') data.entries = await docsOf(store, 'entries', { typeId: { $in: docs.map((d) => d._id) } });
    // Une page ou un article exporté seul emporte ses blocs modèles, formulaires et menus.
    if (scope === 'pages' || scope === 'templates' || scope === 'posts' || scope === 'blockTemplates') {
      let text = JSON.stringify(docs);
      const refs = (key: string) => [...text.matchAll(new RegExp(`"${key}":"([^"]+)"`, 'g'))].map((m) => m[1]);
      if (scope !== 'blockTemplates') {
        const used = await docsOf(store, 'blockTemplates', withTranslations(refs('templateId')));
        if (used.length) data.blockTemplates = used;
        text += JSON.stringify(used);
      }
      data.forms = await docsOf(store, 'forms', { _id: { $in: refs('formId') } });
      data.polls = await docsOf(store, 'polls', { _id: { $in: refs('pollId') } });
      data.menus = await docsOf(store, 'menus', withTranslations(refs('menuId')));
    }
    // Les articles et les menus emportent les catégories qu'ils citent, parents compris.
    if (scope === 'posts' || data.menus) {
      const cited = new Set([...docs.flatMap((d) => (d.categories as string[] | undefined) ?? []), ...[...JSON.stringify(data.menus ?? []).matchAll(/"categoryId":"([^"]+)"/g)].map((m) => m[1])]);
      const all = await docsOf(store, 'categories');
      for (const c of all) if (cited.has(c._id) && c.parentId) cited.add(String(c.parentId));
      if (cited.size) data.categories = all.filter((c) => cited.has(c._id));
    }
  }
  if (withMedia) {
    const used = new Set([...JSON.stringify(data).matchAll(/\/media\/([A-Za-z0-9-]+)\//g)].map((m) => m[1]));
    const files = await store.media.find(scope === 'site' ? {} : { _id: { $in: [...used] } }).toArray();
    if (files.reduce((n, f) => n + f.length, 0) > MAX_EXPORT_MEDIA) throw new HttpError(413, 'Les médias dépassent 200 Mo : exportez sans les médias, ou faites une copie complète du serveur (BACKUP_DIR).');
    data.media = [];
    const folders = new Map((await store.mediaFolders.find().toArray()).map((f) => [f._id, f.name]));
    for (const f of files) (data.media as unknown[]).push({ _id: String(f._id), filename: f.filename, contentType: String(f.metadata?.contentType ?? ''), data: (await readFile(store.media, String(f._id))).toString('base64'), folder: folders.get(String(f.metadata?.folder)) });
  }
  return { format: FORMAT, formatVersion: FORMAT_VERSION, scope, exportedAt: new Date().toISOString(), data } as ExportFile;
}

interface Plan {
  file: ExportFile;
  docs: Map<TransferCollection, AnyDoc[]>;
  preview: ImportPreview;
  conflicts: Set<string>;
}
const label = (d: AnyDoc) => String(d.name ?? d.title ?? (d.draft as { title?: string } | undefined)?.title ?? d._id);

/**
 * Valide tout le fichier et le compare au site, sans rien écrire. `trusted` : une sauvegarde faite par le CMS; un
 * document que les règles actuelles refusent est alors repris tel quel, pour que le retour en arrière reste possible.
 */
export async function planImport(store: Store, input: unknown, { trusted = false } = {}): Promise<Plan> {
  const file = zExport.parse(input);
  const docs: Plan['docs'] = new Map();
  const conflicts = new Set<string>();
  const preview: ImportPreview = { scope: file.scope, exportedAt: file.exportedAt, media: file.data.media?.length ?? 0, settings: Boolean(file.data.settings), collections: [] };
  if (file.data.settings && !trusted) zSettings.parse(file.data.settings);
  for (const m of file.data.media ?? []) {
    zId.parse(m._id);
    if (!sniffFile(Buffer.from(m.data.slice(0, 64), 'base64'), m.filename)) throw new HttpError(400, "« {filename} » n'est pas un fichier accepté", undefined, { filename: m.filename });
  }

  const importedTypes = new Map<string, ContentType>();
  const lookup = async (id: string) => importedTypes.get(id) ?? (await store.contentTypes.findOne({ _id: id }));
  for (const name of TRANSFER_COLLECTIONS) {
    const raw = file.data[name];
    if (!raw) continue;
    const list: AnyDoc[] = [];
    for (const [i, d] of raw.entries()) {
      try {
        list.push((await normalize(name, d, lookup)) as unknown as AnyDoc);
      } catch (e) {
        if (trusted) {
          list.push(d as AnyDoc);
          continue;
        }
        if (e instanceof HttpError) throw e;
        throw new HttpError(400, 'Import impossible : {name}, élément {n} ({label}) invalide', (e as { issues?: unknown }).issues, { name, n: i + 1, label: label(d as AnyDoc) });
      }
    }
    if (new Set(list.map((d) => d._id)).size !== list.length) throw new HttpError(400, 'Import impossible : identifiants en double dans {name}', undefined, { name });
    if (name === 'contentTypes') for (const t of list) importedTypes.set(t._id, t as unknown as ContentType);
    // Le site n'a qu'un en-tête et un pied de page par langue : ceux du fichier visent les zones existantes.
    if (name === 'pages')
      for (const p of list) {
        if (p.kind === 'page') continue;
        const zone = await store.pages.findOne({ kind: p.kind as Page['kind'], lang: (p.lang as Lang | undefined) ?? null });
        if (!zone || zone._id === p._id) continue;
        for (const t of list) if (t.translationOf === p._id) t.translationOf = zone._id;
        Object.assign(p, { _id: zone._id, slug: zone.slug });
      }
    // De même, un original n'a qu'une traduction par langue.
    if (isLinked(name))
      for (const d of list) {
        if (!d.translationOf) continue;
        const same = await col(store, name).findOne({ translationOf: d.translationOf, lang: d.lang });
        if (same) d._id = same._id;
      }
    const current = new Map((await docsOf(store, name, { _id: { $in: list.map((d) => d._id) } })).map((d) => [d._id, d]));
    const added: string[] = [], clashing: string[] = [];
    let identical = 0;
    for (const d of list) {
      const existing = current.get(d._id);
      const comparable = name === 'dataSources' ? maskSource(d as unknown as DataSource) : d;
      if (!existing) added.push(label(d));
      else if (isDeepStrictEqual({ ...comparable, version: 0 }, { ...existing, version: 0 })) identical++;
      else {
        clashing.push(label(d));
        conflicts.add(`${name}:${d._id}`);
      }
    }
    docs.set(name, list);
    preview.collections.push({ name, added, conflicts: clashing, identical });
  }
  return { file, docs, preview, conflicts };
}

export interface ImportOptions { mode: 'merge' | 'replace'; onConflict: 'overwrite' | 'skip' }

/** Les dossiers d'un export sont désignés par leur nom : celui qui existe déjà est repris. */
async function folderNamed(store: Store, name: string): Promise<string> {
  const found = (await store.mediaFolders.find().toArray()).find((f) => f.name.toLowerCase() === name.toLowerCase());
  if (found) return found._id;
  const _id = newId();
  await store.mediaFolders.insertOne({ _id, name });
  return _id;
}

async function write(store: Store, plan: Plan, o: ImportOptions) {
  for (const m of plan.file.data.media ?? []) {
    if (!(await store.media.find({ _id: m._id }).hasNext())) await saveMedia(store, m._id, m.filename, Buffer.from(m.data, 'base64'), m.folder ? await folderNamed(store, m.folder) : undefined);
  }
  const secrets = new Map((await store.dataSources.find().toArray()).map((s) => [s._id, s]));
  for (const [name, list] of plan.docs) {
    const c = col(store, name);
    if (o.mode === 'replace') await c.deleteMany({});
    for (const d of list) {
      if (o.mode === 'merge' && o.onConflict === 'skip' && plan.conflicts.has(`${name}:${d._id}`)) continue;
      const doc = name === 'dataSources' ? (keepSecrets(d as unknown as DataSource, secrets.get(d._id) ?? null) as unknown as AnyDoc) : { ...d };
      if (name === 'pages') {
        doc.slug = await freeSlug(store, String(doc.slug), doc._id, (doc as { lang?: Lang }).lang ?? null);
        const existing = await store.pages.findOne({ _id: doc._id }, { projection: { version: 1 } });
        if (existing) doc.version = existing.version + 1;
      }
      if (name === 'posts' || name === 'categories' || name === 'products') {
        const base = String(doc.slug);
        for (let n = 2; await c.findOne({ slug: String(doc.slug), ...(name === 'posts' && { lang: (doc as { lang?: Lang }).lang ?? null }), _id: { $ne: doc._id } }); n++) doc.slug = `${base}-${n}`;
      }
      await c.replaceOne({ _id: doc._id }, doc, { upsert: true });
    }
  }
  if (plan.file.data.settings && (o.mode === 'replace' || o.onConflict === 'overwrite')) {
    // Déjà validés par `planImport`, sauf ceux d'une sauvegarde reprise telle quelle.
    const s = (zSettings.safeParse(plan.file.data.settings).data ?? plan.file.data.settings) as Settings;
    await store.settings.replaceOne({ _id: 'site' }, s, { upsert: true });
  }
  await upgradeData(store);
}

export async function createBackup(store: Store, reason: string): Promise<string> {
  const id = newId();
  const file = await exportData(store, 'site', undefined, false);
  // Copie complète, jetons d'API compris : elle reste dans la base et n'est jamais téléchargée telle quelle.
  file.data.dataSources = (await store.dataSources.find().toArray()) as unknown as AnyDoc[];
  await new Promise<void>((resolve, reject) => {
    const up = store.backups.openUploadStreamWithId(id, `${file.exportedAt}.json`, { metadata: { reason } });
    up.on('finish', () => resolve()).on('error', reject);
    up.end(JSON.stringify(file));
  });
  for (const f of await store.backups.find().sort({ uploadDate: -1 }).skip(KEEP_BACKUPS).toArray()) await store.backups.delete(f._id);
  return id;
}

export async function readBackup(store: Store, id: string): Promise<ExportFile> {
  if (!(await store.backups.find({ _id: id }).hasNext())) throw notFound('Sauvegarde');
  return JSON.parse((await readFile(store.backups, id)).toString('utf8')) as ExportFile;
}

/** Sauvegarde, puis importe. En cas d'échec en cours d'écriture, l'état précédent est rétabli. */
export async function runImport(store: Store, plan: Plan, o: ImportOptions, reason: string): Promise<string> {
  if (o.mode === 'replace' && plan.file.scope !== 'site') throw new HttpError(400, 'Le remplacement complet demande un export du site entier');
  if (o.mode === 'replace' && !plan.docs.get('pages')?.length) throw new HttpError(400, 'Ce fichier ne contient aucune page : remplacement refusé');
  const backupId = await createBackup(store, reason);
  try {
    await write(store, plan, o);
  } catch (e) {
    const params = (_t: unknown, lang: Lang) => ({ reason: e instanceof HttpError ? e.localized(lang) : e instanceof Error ? e.message : '' });
    try {
      await write(store, await planImport(store, await readBackup(store, backupId), { trusted: true }), { mode: 'replace', onConflict: 'overwrite' });
    } catch (rollback) {
      const failed = new HttpError(500, "L'import a échoué et l'état précédent n'a pas pu être rétabli. Restaurez la dernière sauvegarde dans « Import et export ». Cause : {reason}", { backupId }, params);
      failed.cause = new AggregateError([e, rollback], `Import puis retour en arrière impossibles (sauvegarde ${backupId})`);
      throw failed;
    }
    const failed = new HttpError(500, "L'import a échoué et l'état précédent a été rétabli : {reason}", undefined, params);
    failed.cause = e;
    throw failed;
  }
  return backupId;
}
