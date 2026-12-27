// Variantes réduites des images, au format WebP, créées à la première demande puis conservées.
import sharp from 'sharp';
import { IMAGE_WIDTHS } from '@ologic/shared';
import type { Store, StoredFile } from './store';

export type ImageSize = [width: number, height: number];

/** Dimensions affichées, ou `null` pour les images servies telles quelles : GIF, animations et fichiers illisibles. */
export async function imageSize(content: Buffer): Promise<ImageSize | null> {
  try {
    const m = await sharp(content).metadata();
    if (m.format === 'gif' || (m.pages ?? 1) > 1 || !m.width || !m.height) return null;
    // Les orientations EXIF 5 à 8 échangent largeur et hauteur à l'affichage.
    return (m.orientation ?? 1) >= 5 ? [m.height, m.width] : [m.width, m.height];
  } catch {
    return null;
  }
}

export async function readBytes(bucket: Store['media'], id: string): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const c of bucket.openDownloadStream(id)) chunks.push(c as Buffer);
  return Buffer.concat(chunks);
}

/** Compte les remplacements du fichier; 0 tant qu'il porte son contenu d'origine. */
export const versionOf = (file: Pick<StoredFile, 'metadata'>) => Number(file.metadata?.version ?? 0);

const variantId = (file: StoredFile, width: number) => {
  const version = versionOf(file);
  return `${String(file._id)}-${width}${version ? `-v${version}` : ''}`;
};

export function createImages(store: Store) {
  /** Le contenu d'une version ne change jamais : ses dimensions peuvent rester en mémoire. */
  const sizes = new Map<string, ImageSize | null>();
  const pending = new Map<string, Promise<boolean>>();

  async function sizeOf(file: StoredFile): Promise<ImageSize | null> {
    const id = String(file._id);
    const key = `${id}:${versionOf(file)}`;
    let size = sizes.get(key);
    if (size === undefined) {
      const { width, height } = file.metadata ?? {};
      // Un document n'a pas de dimensions : inutile de le lire.
      if (!String(file.metadata?.contentType ?? 'image/').startsWith('image/')) return null;
      // Les images reçues avant l'enregistrement des dimensions sont mesurées à la première utilisation.
      size = typeof width === 'number' && typeof height === 'number' ? [width, height] : await readBytes(store.media, id).then(imageSize, () => null);
      sizes.set(key, size);
    }
    return size;
  }

  async function create(file: StoredFile, width: number): Promise<boolean> {
    const id = variantId(file, width);
    if (await store.variants.find({ _id: id }).hasNext()) return true;
    const size = await sizeOf(file);
    if (!size || size[0] <= width) return false;
    try {
      const data = await sharp(await readBytes(store.media, String(file._id))).rotate().resize({ width }).webp({ quality: 80 }).toBuffer();
      await new Promise<void>((resolve, reject) => {
        const up = store.variants.openUploadStreamWithId(id, `${id}.webp`, { metadata: { contentType: 'image/webp' } });
        up.on('finish', () => resolve()).on('error', reject);
        up.end(data);
      });
      return true;
    } catch {
      // Image abîmée, ou variante créée au même moment par une autre instance : on sert alors ce qui existe.
      return store.variants.find({ _id: id }).hasNext();
    }
  }

  return {
    /** Identifiant de la variante, ou `null` s'il faut servir l'original. */
    async variant(file: StoredFile, width: number): Promise<string | null> {
      const id = variantId(file, width);
      let job = pending.get(id);
      if (!job) pending.set(id, (job = create(file, width).finally(() => pending.delete(id))));
      return (await job) ? id : null;
    },
    /** Dimensions des images et taille des documents de la médiathèque cités dans `content`. */
    async sizesIn(content: unknown): Promise<{ images: Record<string, ImageSize>; files: Record<string, number> }> {
      const ids = [...new Set([...JSON.stringify(content).matchAll(/\/media\/([A-Za-z0-9-]+)\//g)].map((m) => m[1]))];
      const images: Record<string, ImageSize> = {};
      const files: Record<string, number> = {};
      if (!ids.length) return { images, files };
      for (const file of await store.media.find({ _id: { $in: ids } }).toArray()) {
        if (!String(file.metadata?.contentType ?? 'image/').startsWith('image/')) files[String(file._id)] = file.length;
        const size = await sizeOf(file);
        if (size) images[String(file._id)] = size;
      }
      return { images, files };
    },
    /** Ajoute `v=N` aux adresses des fichiers remplacés, pour que les navigateurs ne montrent pas leur copie périmée. */
    async versioned(html: string): Promise<string> {
      const address = /\/media\/([A-Za-z0-9-]+)\/[^"'\s)<>?#&,\\]*(\?[^"'\s)<>#,]*)?/g;
      const ids = [...new Set([...html.matchAll(address)].map((m) => m[1]))];
      if (!ids.length) return html;
      const versions = new Map((await store.media.find({ _id: { $in: ids } }).toArray()).map((f) => [String(f._id), versionOf(f)]));
      return html.replace(address, (url, id: string, query?: string) => (versions.get(id) ? `${url}${query ? '&' : '?'}v=${versions.get(id)}` : url));
    },
    /** Efface les variantes de toutes les versions du fichier. */
    async remove(mediaId: string) {
      const widths = IMAGE_WIDTHS.join('|');
      for (const { _id } of await store.variants.find({ _id: { $regex: `^${mediaId}-(${widths})(-v\\d+)?$` } }).toArray()) await store.variants.delete(String(_id));
      for (const key of sizes.keys()) if (key.startsWith(`${mediaId}:`)) sizes.delete(key);
    },
  };
}
export type Images = ReturnType<typeof createImages>;
