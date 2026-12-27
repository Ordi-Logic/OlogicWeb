// Retire des photos la position GPS et les autres métadonnées (appareil, date, auteur, commentaires, vignette), sans
// recompresser l'image : seules les parties qui les portent sont enlevées. L'orientation et le profil de couleur restent.
import { crc32 } from 'node:zlib';
import sharp from 'sharp';

/** Bloc EXIF réduit à l'orientation. */
function orientationTiff(orientation: number): Buffer {
  const tiff = Buffer.from('4d4d002a00000008000101120003000000010000000000000000', 'hex');
  tiff.writeUInt16BE(orientation, 18);
  return tiff;
}
const EXIF_HEADER = Buffer.from('Exif\0\0', 'latin1');
const startsWith = (b: Buffer, at: number, text: string) => b.toString('latin1', at, at + text.length) === text;

/** `null` : structure inattendue. */
function jpeg(b: Buffer, orientation: number): Buffer | null {
  const parts: Buffer[] = [];
  let at = 2;
  while (at + 1 < b.length) {
    if (b[at] !== 0xff) return null;
    const marker = b[at + 1];
    if (marker === 0xff) { at++; continue; }
    // Fin de l'image : ce qui suit (seconde image d'un téléphone, vidéo jointe) porte ses propres métadonnées.
    if (marker === 0xd9) { parts.push(b.subarray(at, at + 2)); break; }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { parts.push(b.subarray(at, at + 2)); at += 2; continue; }
    if (at + 4 > b.length) return null;
    let end = at + 2 + b.readUInt16BE(at + 2);
    const application = marker >= 0xe0 && marker <= 0xef;
    // Restent l'en-tête JFIF, le profil de couleur et la marque Adobe, nécessaire aux couleurs CMJN.
    const needed = (marker === 0xe0 && startsWith(b, at + 4, 'JFIF\0')) || (marker === 0xe2 && startsWith(b, at + 4, 'ICC_PROFILE\0')) || marker === 0xee;
    // Les données compressées suivent l'en-tête d'un balayage, jusqu'au prochain vrai marqueur.
    if (marker === 0xda) while (end < b.length && !(b[end] === 0xff && b[end + 1] !== 0x00 && b[end + 1] !== 0xff && !(b[end + 1] >= 0xd0 && b[end + 1] <= 0xd7))) end++;
    if (needed || (!application && marker !== 0xfe)) parts.push(b.subarray(at, end));
    at = end;
  }
  if (orientation > 1) {
    const data = Buffer.concat([EXIF_HEADER, orientationTiff(orientation)]);
    const segment = Buffer.concat([Buffer.from([0xff, 0xe1, 0, data.length + 2]), data]);
    parts.splice(parts[0]?.[1] === 0xe0 ? 1 : 0, 0, segment);
  }
  return Buffer.concat([b.subarray(0, 2), ...parts]);
}

const PNG_METADATA = new Set(['eXIf', 'tEXt', 'zTXt', 'iTXt', 'tIME']);

function png(b: Buffer, orientation: number): Buffer | null {
  const parts = [b.subarray(0, 8)];
  let oriented = orientation <= 1;
  for (let at = 8; at + 12 <= b.length;) {
    const end = at + 12 + b.readUInt32BE(at);
    const type = b.toString('latin1', at + 4, at + 8);
    if (end > b.length) return null;
    if (type === 'IDAT' && !oriented) {
      const body = Buffer.concat([Buffer.from('eXIf', 'latin1'), orientationTiff(orientation)]);
      const length = Buffer.alloc(4);
      const sum = Buffer.alloc(4);
      length.writeUInt32BE(body.length - 4);
      sum.writeUInt32BE(crc32(body));
      parts.push(length, body, sum);
      oriented = true;
    }
    if (!PNG_METADATA.has(type)) parts.push(b.subarray(at, end));
    at = end;
    if (type === 'IEND') return Buffer.concat(parts);
  }
  return null;
}

function webp(b: Buffer, orientation: number): Buffer | null {
  const limit = Math.min(b.length, 8 + b.readUInt32LE(4));
  const parts: Buffer[] = [];
  let header: Buffer | undefined;
  for (let at = 12; at + 8 <= limit;) {
    const size = b.readUInt32LE(at + 4);
    const end = at + 8 + size + (size % 2);
    const type = b.toString('latin1', at, at + 4);
    if (at + 8 + size > limit) return null;
    if (type !== 'EXIF' && type !== 'XMP ') parts.push(type === 'VP8X' ? (header = Buffer.from(b.subarray(at, end))) : b.subarray(at, end));
    at = end;
  }
  // Drapeaux de l'en-tête étendu : EXIF (0x08) et XMP (0x04).
  if (header) header[8] &= ~0x0c;
  if (header && orientation > 1) {
    const tiff = orientationTiff(orientation);
    const chunk = Buffer.alloc(8);
    chunk.write('EXIF', 'latin1');
    chunk.writeUInt32LE(tiff.length, 4);
    header[8] |= 0x08;
    parts.push(chunk, tiff);
  }
  const out = Buffer.concat([b.subarray(0, 12), ...parts]);
  out.writeUInt32LE(out.length - 8, 4);
  return out;
}

/** AVIF : les métadonnées sont référencées par leur position; on les vide sur place, à longueur égale. */
function blank(b: Buffer, exif: Buffer | undefined, xmp: Buffer | undefined, orientation: number): Buffer {
  const out = Buffer.from(b);
  const start = exif ? Math.max(exif.indexOf('MM\0*'), exif.indexOf('II*\0')) : -1;
  if (exif && start >= 0) {
    const tiff = exif.subarray(start);
    const at = out.indexOf(tiff);
    if (at >= 0) {
      out.fill(0, at, at + tiff.length);
      orientationTiff(orientation).copy(out, at, 0, tiff.length);
    }
  }
  if (xmp?.length) {
    const at = out.indexOf(xmp);
    if (at >= 0) out.fill(' ', at, at + xmp.length);
  }
  return out;
}

/** La photo sans ses métadonnées; le contenu reçu, tel quel, s'il n'y a rien à retirer (GIF et documents compris). */
export async function stripMetadata(content: Buffer, type: string): Promise<Buffer> {
  if (!['image/jpeg', 'image/png', 'image/webp', 'image/avif'].includes(type)) return content;
  const meta = await sharp(content).metadata().catch(() => null);
  if (!meta) return content;
  const orientation = meta.orientation ?? 1;
  let out: Buffer | null;
  if (type === 'image/avif') out = blank(content, meta.exif, meta.xmp, orientation);
  else {
    out = (type === 'image/jpeg' ? jpeg : type === 'image/png' ? png : webp)(content, orientation);
    // Fichier mal formé mais lisible : on le réécrit, ce qui laisse de côté les métadonnées.
    if (!out) out = await sharp(content, { animated: true }).rotate().keepIccProfile().toBuffer().catch(() => content);
  }
  return out.equals(content) ? content : out;
}
