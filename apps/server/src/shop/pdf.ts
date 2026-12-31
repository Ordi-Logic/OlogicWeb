// Mise en page commune aux PDF de la boutique : en-tête de l'entreprise, tableaux et numéros de page.
import PDFDocument from 'pdfkit';
import sharp from 'sharp';
import type { Business, Lang } from '@ologic/shared';
import { readBytes } from '../images';
import { getSettings } from '../render/context';
import type { Store } from '../store';

export const MARGIN = 50;
const REGULAR = 'Helvetica';
const BOLD = 'Helvetica-Bold';
const GREY = '#555555';
const LINE = '#cccccc';

/** Les polices intégrées au PDF n'ont pas l'espace fine insécable. */
const clean = (text: string) => text.replace(/\u202f/g, '\u00a0').replace(/\r/g, '');

export interface Company extends Business { picture: Buffer | null }

/** L'entreprise telle qu'elle s'imprime : nom du site à défaut, et logo de la médiathèque converti en PNG. */
export async function company(store: Store, business: Business, lang: Lang): Promise<Company> {
  const site = await getSettings(store);
  const name = business.name || site.translations[lang]?.siteName || site.siteName;
  // Seule la médiathèque est lue : le serveur ne télécharge pas une image d'ailleurs.
  const id = /^\/media\/([A-Za-z0-9-]+)\//.exec(business.logo)?.[1];
  const picture = id
    ? await readBytes(store.media, id).then((content) => sharp(content).rotate().resize({ width: 600, height: 300, fit: 'inside', withoutEnlargement: true }).png().toBuffer()).catch(() => null)
    : null;
  return { ...business, name, picture };
}

export interface Column { label: string; width: number; right?: boolean }

export function createPdf(title: string, lang: Lang) {
  const doc = new PDFDocument({ size: 'LETTER', margin: MARGIN, bufferPages: true, info: { Title: title }, lang: lang === 'en' ? 'en-CA' : 'fr-CA' });
  const chunks: Buffer[] = [];
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on('data', (c: Buffer) => chunks.push(c)).on('end', () => resolve(Buffer.concat(chunks))).on('error', reject);
  });
  const width = doc.page.width - 2 * MARGIN;
  const bottom = () => doc.page.height - MARGIN - 20;

  /** Passe à la page suivante s'il ne reste pas `height` points. */
  function room(height: number): boolean {
    if (doc.y + height <= bottom()) return false;
    doc.addPage();
    return true;
  }

  function text(value: string, { bold = false, size = 10, grey = false, right = false, x = MARGIN, w = width } = {}) {
    doc.font(bold ? BOLD : REGULAR).fontSize(size).fillColor(grey ? GREY : 'black');
    room(doc.heightOfString(clean(value), { width: w }));
    doc.text(clean(value), x, doc.y, { width: w, align: right ? 'right' : 'left' });
  }

  /** L'entreprise à gauche, le titre du document à droite. */
  function header(from: Company, heading: string, details: string[]) {
    const half = width / 2 - 10;
    const top = doc.y;
    if (from.picture) {
      doc.image(from.picture, MARGIN, top, { fit: [180, 70] });
      doc.y = top + 78;
    }
    text(from.name, { bold: true, size: 13, w: half });
    for (const line of [from.address, from.phone, from.email, from.website, from.registration]) if (line) text(line, { grey: true, size: 9, w: half });
    const left = doc.y;
    doc.y = top;
    const x = MARGIN + width / 2 + 10;
    text(heading, { bold: true, size: 18, right: true, x, w: half });
    for (const line of details) text(line, { right: true, x, w: half });
    doc.y = Math.max(left, doc.y) + 18;
  }

  function table(columns: Column[], rows: string[][], { bold = false } = {}) {
    const row = (cells: string[], strong: boolean, head: boolean) => {
      doc.font(strong ? BOLD : REGULAR).fontSize(9);
      const height = Math.max(...cells.map((c, i) => doc.heightOfString(clean(c), { width: columns[i]!.width - 8 }))) + 8;
      // Les titres de colonnes reviennent en haut de chaque page.
      if (room(height) && !head) {
        row(columns.map((c) => c.label), true, true);
        doc.font(strong ? BOLD : REGULAR);
      }
      const y = doc.y;
      let x = MARGIN;
      doc.fillColor(head ? GREY : 'black');
      cells.forEach((cell, i) => {
        const column = columns[i]!;
        doc.text(clean(cell), x + 4, y + 4, { width: column.width - 8, align: column.right ? 'right' : 'left' });
        x += column.width;
      });
      doc.moveTo(MARGIN, y + height).lineTo(x, y + height).lineWidth(0.5).strokeColor(LINE).stroke();
      doc.y = y + height;
    };
    if (columns.some((c) => c.label)) row(columns.map((c) => c.label), true, true);
    for (const cells of rows) row(cells, bold, false);
    doc.x = MARGIN;
  }

  /** Numérote les pages, puis rend le fichier. */
  function end(footer = '') {
    const { start, count } = doc.bufferedPageRange();
    for (let i = start; i < start + count; i++) {
      doc.switchToPage(i);
      // Sous la marge, pdfkit ajouterait une page.
      doc.page.margins.bottom = 0;
      doc.font(REGULAR).fontSize(8).fillColor(GREY).text(clean([footer, `${i + 1} / ${count}`].filter(Boolean).join('  ·  ')), MARGIN, doc.page.height - 35, { width, align: 'center', lineBreak: false });
    }
    doc.end();
    return done;
  }

  return { doc, width, text, header, table, room, end, space: (n = 12) => void (doc.y += n) };
}
