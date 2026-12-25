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

const variantId = (id: string, width: number) => `${id}-${width}`;

export function createImages(store: Store) {
  /** Le contenu d'un identifiant ne change jamais : les dimensions peuvent rester en mémoire. */
  const sizes = new Map<string, ImageSize | null>();
  const pending = new Map<string, Promise<boolean>>();

  async function sizeOf(file: StoredFile): Promise<ImageSize | null> {
    const id = String(file._id);
    let size = sizes.get(id);
    if (size === undefined) {
      const { width, height } = file.metadata ?? {};
      // Les images reçues avant l'enregistrement des dimensions sont mesurées à la première utilisation.
      size = typeof width === 'number' && typeof height === 'number' ? [width, height] : await readBytes(store.media, id).then(imageSize, () => null);
      sizes.set(id, size);
    }
    return size;
  }

  async function create(file: StoredFile, width: number): Promise<boolean> {
    const id = variantId(String(file._id), width);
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
      const id = variantId(String(file._id), width);
      let job = pending.get(id);
      if (!job) pending.set(id, (job = create(file, width).finally(() => pending.delete(id))));
      return (await job) ? id : null;
    },
    /** Dimensions des images de la médiathèque citées dans `content`. */
    async sizesIn(content: unknown): Promise<Record<string, ImageSize>> {
      const ids = [...new Set([...JSON.stringify(content).matchAll(/\/media\/([A-Za-z0-9-]+)\//g)].map((m) => m[1]))];
      if (!ids.length) return {};
      const out: Record<string, ImageSize> = {};
      for (const file of await store.media.find({ _id: { $in: ids } }).toArray()) {
        const size = await sizeOf(file);
        if (size) out[String(file._id)] = size;
      }
      return out;
    },
    async remove(mediaId: string) {
      for (const width of IMAGE_WIDTHS)
        if (await store.variants.find({ _id: variantId(mediaId, width) }).hasNext()) await store.variants.delete(variantId(mediaId, width));
      sizes.delete(mediaId);
    },
  };
}
export type Images = ReturnType<typeof createImages>;
