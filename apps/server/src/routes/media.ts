import type { FastifyInstance } from 'fastify';
import { IMAGE_WIDTHS, newId, type MediaItem } from '@ologic/shared';
import type { Store, StoredFile } from '../store';
import { HttpError, notFound } from '../errors';
import { imageSize, type Images } from '../images';
import { mediaUsage } from '../mediaUsage';
import { stripMetadata } from '../metadata';
import type { Backups } from '../backup';
import { getSettings } from '../render/context';

export const MAX_MEDIA = 15 * 1024 * 1024;

/** Type réel d'après le contenu : ni l'extension ni le type annoncé ne sont fiables. Le SVG est exclu, car il peut contenir du script. */
export function sniffImage(b: Buffer): { type: string; ext: string } | null {
  if (b.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return { type: 'image/jpeg', ext: 'jpg' };
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { type: 'image/png', ext: 'png' };
  if (/^GIF8[79]a/.test(b.toString('latin1', 0, 6))) return { type: 'image/gif', ext: 'gif' };
  if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return { type: 'image/webp', ext: 'webp' };
  if (b.toString('latin1', 4, 8) === 'ftyp' && /avi[fs]/.test(b.toString('latin1', 8, 32))) return { type: 'image/avif', ext: 'avif' };
  return null;
}

// Les formats bureautiques sont des archives ZIP : seule l'extension les distingue.
const ARCHIVES: Record<string, string> = {
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  odt: 'application/vnd.oasis.opendocument.text',
  ods: 'application/vnd.oasis.opendocument.spreadsheet',
  odp: 'application/vnd.oasis.opendocument.presentation',
  zip: 'application/zip',
};

/** Image ou document accepté. Les documents sont toujours servis en téléchargement. */
export function sniffFile(b: Buffer, filename: string): { type: string; ext: string } | null {
  const image = sniffImage(b);
  if (image) return image;
  if (b.toString('latin1', 0, 5) === '%PDF-') return { type: 'application/pdf', ext: 'pdf' };
  const ext = /\.([a-z]+)$/i.exec(filename)?.[1].toLowerCase() ?? '';
  return b.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04])) && Object.hasOwn(ARCHIVES, ext) ? { type: ARCHIVES[ext], ext } : null;
}

export async function saveMedia(store: Store, id: string, filename: string, content: Buffer): Promise<void> {
  if (content.length > MAX_MEDIA) throw new HttpError(413, 'Fichier trop volumineux (maximum 15 Mo)');
  const kind = sniffFile(content, filename);
  if (!kind) throw new HttpError(400, "« {filename} » n'est pas un fichier accepté (image JPEG, PNG, GIF, WebP ou AVIF ; document PDF, DOCX, XLSX, PPTX, ODT, ODS, ODP ou ZIP)", undefined, { filename });
  const name = `${filename.replace(/\.[^.]*$/, '').normalize('NFC').replace(/[^\p{L}\p{N} _-]+/gu, '-').slice(0, 120) || 'fichier'}.${kind.ext}`;
  const size = kind.type.startsWith('image/') ? await imageSize(content) : null;
  await new Promise<void>((resolve, reject) => {
    const up = store.media.openUploadStreamWithId(id, name, { metadata: { contentType: kind.type, ...(size ? { width: size[0], height: size[1] } : {}) } });
    up.on('finish', () => resolve()).on('error', reject);
    up.end(content);
  });
}

export async function readFile(bucket: Store['media'], id: string): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const c of bucket.openDownloadStream(id)) chunks.push(c as Buffer);
  return Buffer.concat(chunks);
}

export const mediaItem = (f: StoredFile): MediaItem => {
  const id = String(f._id);
  return { _id: id, filename: f.filename, contentType: String(f.metadata?.contentType ?? ''), size: f.length, uploadedAt: f.uploadDate.toISOString(), url: `/media/${id}/${encodeURIComponent(f.filename).replace(/[()']/g, '-')}` };
};

export function registerMedia(app: FastifyInstance, store: Store, images: Images, backups: Backups) {
  app.get('/api/media', { config: { access: 'lecture' } }, async () => (await store.media.find().sort({ uploadDate: -1 }).toArray()).map(mediaItem));

  app.get('/api/media/usage', { config: { access: 'lecture' } }, () => mediaUsage(store));

  app.post('/api/media', { config: { access: 'ecriture' } }, async (req) => {
    const saved: MediaItem[] = [];
    const { keepPhotoMetadata } = await getSettings(store);
    for await (const part of req.files({ limits: { fileSize: MAX_MEDIA, files: 20 } })) {
      const id = newId();
      const content = await part.toBuffer();
      const type = sniffImage(content)?.type;
      await saveMedia(store, id, part.filename || 'fichier', type && !keepPhotoMetadata ? await stripMetadata(content, type) : content);
      const [file] = await store.media.find({ _id: id }).toArray();
      saved.push(mediaItem(file));
    }
    if (!saved.length) throw new HttpError(400, 'Aucun fichier reçu');
    return saved;
  });

  // Photos déjà enregistrées : définitif, d'où la copie complète faite d'abord quand elle est configurée.
  app.post('/api/media/clean', { config: { access: 'admin' } }, async () => {
    if ((await backups.status()).enabled) {
      await backups.run();
      const { error } = await backups.status();
      if (error) throw new HttpError(500, 'La copie complète a échoué, aucune photo n’a été modifiée : {reason}', undefined, { reason: error });
    }
    let cleaned = 0;
    let failed = 0;
    for (const file of await store.media.find().toArray()) {
      const id = String(file._id);
      const type = String(file.metadata?.contentType ?? '');
      if (!type.startsWith('image/')) continue;
      try {
        const content = await readFile(store.media, id);
        const clean = await stripMetadata(content, type);
        if (clean === content) continue;
        await store.media.replace(id, clean);
        cleaned++;
      } catch (e) {
        app.log.warn(e, `Métadonnées non retirées : ${file.filename}`);
        failed++;
      }
    }
    return { cleaned, failed };
  });

  app.delete<{ Params: { id: string } }>('/api/media/:id', { config: { access: 'ecriture' } }, async (req) => {
    if (!(await store.media.find({ _id: req.params.id }).hasNext())) throw notFound('Fichier');
    await store.media.delete(req.params.id);
    await images.remove(req.params.id);
    return { ok: true };
  });

  app.get<{ Params: { id: string }; Querystring: { w?: string } }>('/media/:id/*', async (req, reply) => {
    const { w } = req.query;
    const width = IMAGE_WIDTHS.find((n) => String(n) === w);
    // Seules quelques largeurs sont permises : un visiteur ne doit pas pouvoir faire calculer des images à volonté.
    if (w !== undefined && !width) throw new HttpError(400, 'Largeurs possibles : {widths}', undefined, { widths: IMAGE_WIDTHS.join(', ') });
    const [file] = await store.media.find({ _id: req.params.id }).toArray();
    if (!file) throw notFound('Fichier');
    // La longueur distingue un fichier nettoyé de ses métadonnées de sa version précédente.
    const etag = `"${req.params.id}-${file.length}${width ? `-${width}` : ''}"`;
    if (req.headers['if-none-match'] === etag) return reply.code(304).send();
    const variant = width ? await images.variant(file, width) : null;
    const [sent] = variant ? await store.variants.find({ _id: variant }).toArray() : [file];
    if (!String(file.metadata?.contentType).startsWith('image/'))
      reply.header('content-disposition', `attachment; filename*=UTF-8''${encodeURIComponent(file.filename).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16)}`)}`);
    return reply
      .type(String(sent.metadata?.contentType ?? 'application/octet-stream'))
      .header('content-length', sent.length)
      .header('cache-control', 'public, max-age=31536000, immutable')
      .header('etag', etag)
      .send(variant ? store.variants.openDownloadStream(variant) : store.media.openDownloadStream(req.params.id));
  });
}
