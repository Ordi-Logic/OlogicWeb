import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { stripMetadata } from '../../apps/server/src/metadata';

const FORMATS = ['jpeg', 'png', 'webp', 'avif'] as const;
/** Image 4 × 2 avec un auteur et une position. */
const photo = (format: (typeof FORMATS)[number], orientation?: number) => {
  let image = sharp({ create: { width: 4, height: 2, channels: 3, background: '#c33' } })
    .withExif({ IFD0: { Copyright: 'SECRET-AUTEUR' }, IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '45/1 30/1 0/1' } });
  if (orientation) image = image.withMetadata({ orientation });
  return image.toFormat(format).toBuffer();
};
const pixels = (b: Buffer) => sharp(b).raw().toBuffer();

describe('métadonnées des photos', () => {
  it.each(FORMATS)('sont retirées d’un %s sans toucher aux pixels', async (format) => {
    const original = await photo(format);
    expect(original.includes('SECRET-AUTEUR')).toBe(true);
    const clean = await stripMetadata(original, `image/${format}`);
    expect(clean.includes('SECRET-AUTEUR')).toBe(false);
    expect(await pixels(clean)).toEqual(await pixels(original));
    // Une seconde fois : plus rien à retirer, le même contenu revient.
    expect(await stripMetadata(clean, `image/${format}`)).toBe(clean);
  });

  it.each(['jpeg', 'png', 'webp'] as const)('gardent l’orientation d’un %s', async (format) => {
    const clean = await stripMetadata(await photo(format, 6), `image/${format}`);
    expect(clean.includes('SECRET-AUTEUR')).toBe(false);
    expect((await sharp(clean).metadata()).orientation).toBe(6);
  });

  it('retire aussi ce qui suit la fin d’un JPEG', async () => {
    const original = Buffer.concat([await photo('jpeg'), Buffer.from('VIDEO-JOINTE')]);
    expect((await stripMetadata(original, 'image/jpeg')).includes('VIDEO-JOINTE')).toBe(false);
  });

  it('laisse les autres fichiers tels quels', async () => {
    const pdf = Buffer.from('%PDF-1.4 SECRET');
    expect(await stripMetadata(pdf, 'application/pdf')).toBe(pdf);
  });
});
