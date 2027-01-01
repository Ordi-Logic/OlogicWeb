import type { Lang } from '@ologic/shared';
import { getBlock } from '@ologic/blocks';
import { dayIn, isSafeHref, isSafeImage, type Binding, type Block, type ContentType, type DataSource } from '@ologic/shared';
import type { Filter, Store } from '../store';
import { escapeHtml } from '../sanitize';
import { fetchJson } from './fetchJson';
import { HttpError } from '../errors';

type Row = Record<string, unknown>;
type ResolvedBlock = Pick<Block, 'type' | 'binding'> & Partial<Pick<Block, 'props'>>;

export const getPath = (value: unknown, path: string): unknown =>
  path ? path.split('.').reduce<unknown>((v, k) => (v !== null && typeof v === 'object' && Object.hasOwn(v, k) ? (v as Row)[k] : undefined), value) : value;

const toText = (v: unknown): string => (v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : v === true ? 'Oui' : v === false ? 'Non' : String(v));

function compare(a: unknown, b: unknown): number {
  const x = Number(a), y = Number(b);
  if (a !== '' && b !== '' && a != null && b != null && !Number.isNaN(x) && !Number.isNaN(y)) return x - y;
  return toText(a).localeCompare(toText(b), 'fr');
}

export function applyFilters(rows: Row[], binding: Binding): Row[] {
  let out = rows.filter((r) =>
    binding.filters.every((f) => {
      const v = getPath(r, f.field);
      if (f.op === 'eq') return toText(v) === f.value || String(v) === f.value;
      if (f.op === 'ne') return toText(v) !== f.value && String(v) !== f.value;
      if (f.op === 'contains') return toText(v).toLowerCase().includes(f.value.toLowerCase());
      if (v === undefined || v === null || v === '') return false;
      return f.op === 'gt' ? compare(v, f.value) > 0 : compare(v, f.value) < 0;
    }),
  );
  if (binding.sort) {
    const { field, dir } = binding.sort;
    out = [...out].sort((a, b) => compare(getPath(a, field), getPath(b, field)) * (dir === 'asc' ? 1 : -1));
  }
  return out.slice(0, binding.limit);
}

function collectionQuery(type: ContentType, binding: Binding): Filter {
  const conditions: Record<string, unknown>[] = binding.filters.map((f) => {
    const field = type.fields.find((x) => x.key === f.field);
    const value = field?.type === 'number' ? Number(f.value) : field?.type === 'boolean' ? /^(true|oui|1)$/i.test(f.value) : f.value;
    const op = { eq: { $eq: value }, ne: { $ne: value }, gt: { $gt: value }, lt: { $lt: value }, contains: { $regex: f.value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' } }[f.op];
    return { [`values.${f.field}`]: op };
  });
  return { typeId: type._id, status: 'published', ...(conditions.length ? { $and: conditions } : {}) };
}

/** Attente accordée au rafraîchissement avant de servir les données précédentes. */
const STALE_WAIT = 500;
/** Après un échec, la source n'est pas rappelée pendant ce délai. */
export const FAILURE_PAUSE = 30_000;

export function createDataService(store: Store, allowedPrivateHosts: string[], warn: (message: string) => void = () => undefined) {
  const cache = new Map<string, { at: number; data: unknown }>();
  const pending = new Map<string, Promise<unknown>>();
  const failures = new Map<string, { at: number; error: unknown }>();

  const load = (source: DataSource): Promise<unknown> => {
    const key = `${source._id}:${source.updatedAt}`;
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < source.cacheSeconds * 1000) return Promise.resolve(hit.data);
    const failed = failures.get(key);
    if (failed && Date.now() - failed.at < FAILURE_PAUSE) return hit ? Promise.resolve(hit.data) : Promise.reject(failed.error);
    let job = pending.get(key);
    if (!job) {
      job = fetchJson(source, allowedPrivateHosts)
        .then(
          (data) => {
            for (const map of [cache, failures]) for (const k of map.keys()) if (k.startsWith(`${source._id}:`)) map.delete(k);
            cache.set(key, { at: Date.now(), data });
            return data;
          },
          (error: unknown) => {
            failures.set(key, { at: Date.now(), error });
            warn(`Source d’API « ${source.name} » indisponible : ${error instanceof Error ? error.message : String(error)}`);
            throw error;
          },
        )
        .finally(() => pending.delete(key));
      pending.set(key, job);
    }
    if (!hit) return job;
    // API lente ou en panne : mieux vaut des données un peu anciennes que faire attendre la page.
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<unknown>((resolve) => (timer = setTimeout(resolve, STALE_WAIT, hit.data)));
    return Promise.race([job.catch(() => hit.data), late]).finally(() => clearTimeout(timer));
  };

  const listItems = (data: unknown, source: Pick<DataSource, 'itemsPath'>): Row[] => {
    const items = getPath(data, source.itemsPath);
    if (items === undefined) throw new HttpError(502, "Le chemin « {path} » n'existe pas dans la réponse", undefined, { path: source.itemsPath });
    return (Array.isArray(items) ? items : [items]).map((i) => (i !== null && typeof i === 'object' ? (i as Row) : { valeur: i }));
  };

  async function rowsFor(binding: Binding, lang: Lang | null): Promise<{ rows: Row[]; richFields: Set<string> }> {
    if (binding.kind === 'api') {
      const source = await store.dataSources.findOne({ _id: binding.sourceId });
      if (!source) throw new HttpError(502, "La source d'API n'existe plus");
      return { rows: applyFilters(listItems(await load(source), source), binding), richFields: new Set() };
    }
    const type = await store.contentTypes.findOne({ _id: binding.sourceId });
    if (!type) throw new HttpError(502, "La collection n'existe plus");
    const entries = await store.entries
      .find(collectionQuery(type, binding))
      .collation({ locale: 'fr' })
      .sort(binding.sort ? { [`values.${binding.sort.field}`]: binding.sort.dir === 'asc' ? 1 : -1, _id: 1 } : { createdAt: -1, _id: 1 })
      .limit(binding.limit)
      .toArray();
    // Une entrée traduite remplace les textes saisis; le tri et les filtres portent sur les valeurs d'origine.
    const local = (e: (typeof entries)[number]) => ({ ...e.values, ...Object.fromEntries(Object.entries((lang && e.translations?.[lang]) || {}).filter(([, v]) => v)) });
    return { rows: entries.map(local), richFields: new Set(type.fields.filter((f) => f.type === 'richtext').map((f) => f.key)) };
  }

  /** Lignes prêtes à afficher : seules les propriétés associées sortent, chacune nettoyée selon son usage. */
  async function resolve(block: ResolvedBlock, lang: Lang | null, today: string): Promise<Record<string, string>[]> {
    const def = getBlock(block.type);
    const bindable = def?.bindable;
    if (!block.binding || !bindable) return [];
    const select = def!.selectRows;
    // Le bloc choisit ses lignes avant la limite : on en lit autant que le permet une source.
    const { rows, richFields } = await rowsFor(select ? { ...block.binding, limit: 1000 } : block.binding, lang);
    const mapped = bindable.filter((p) => block.binding!.map[p.key]);
    const out = rows.map((row) =>
      Object.fromEntries(
        mapped.map((p) => {
          const path = block.binding!.map[p.key];
          const text = toText(getPath(row, path));
          if (p.kind === 'link') return [p.key, isSafeHref(text) ? text : ''];
          if (p.kind === 'image') return [p.key, isSafeImage(text) ? text : ''];
          if (p.kind === 'html') return [p.key, richFields.has(path) ? text : text && `<p>${escapeHtml(text).replace(/\n/g, '<br>')}</p>`];
          return [p.key, richFields.has(path) ? text.replace(/<[^>]*>/g, ' ').trim() : text];
        }),
      ),
    );
    return select ? select({ ...(def!.defaults as object), ...block.props }, out, today).slice(0, block.binding.limit) : out;
  }

  async function resolveAll(blocks: (ResolvedBlock & Pick<Block, 'id'>)[], onError?: (blockId: string, message: string) => void, lang: Lang | null = null, today = dayIn('')) {
    const data: Record<string, Record<string, string>[]> = {};
    await Promise.all(
      blocks.filter((b) => b.binding).map(async (b) => {
        try {
          data[b.id] = await resolve(b, lang, today);
        } catch (e) {
          data[b.id] = [];
          onError?.(b.id, e instanceof Error ? e.message : String(e));
        }
      }),
    );
    return data;
  }

  /** Essai d'une source : appel direct, sans cache. */
  async function test(source: Pick<DataSource, 'url' | 'headers' | 'itemsPath'>) {
    const items = listItems(await fetchJson(source, allowedPrivateHosts), source);
    return { count: items.length, sample: items.slice(0, 3), fields: fieldPaths(items.slice(0, 20)) };
  }
  async function apiFields(sourceId: string) {
    const source = await store.dataSources.findOne({ _id: sourceId });
    return source ? fieldPaths(listItems(await load(source), source).slice(0, 20)) : [];
  }
  return { resolveAll, test, apiFields };
}
export type DataService = ReturnType<typeof createDataService>;

/** Champs disponibles dans un échantillon, sur trois niveaux. */
export function fieldPaths(rows: Row[]): string[] {
  const out = new Set<string>();
  const walk = (v: Row, prefix: string, depth: number) => {
    for (const [k, x] of Object.entries(v)) {
      const path = prefix + k;
      if (x !== null && typeof x === 'object' && !Array.isArray(x) && depth < 3) walk(x as Row, `${path}.`, depth + 1);
      else out.add(path);
    }
  };
  for (const r of rows) walk(r, '', 1);
  return [...out];
}
