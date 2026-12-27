import type { T } from '@ologic/shared';

/** Fichier CSV lisible par un tableur : séparateur « ; », avec la marque d'encodage. */
export function toCsv(rows: unknown[][], t: T): string {
  const cell = (v: unknown) => {
    let s = Array.isArray(v) ? v.join(', ') : v === true ? t('Oui') : v === false ? t('Non') : String(v ?? '');
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // empêche un tableur d'exécuter une formule
    return `"${s.replace(/"/g, '""')}"`;
  };
  return '\ufeff' + rows.map((r) => r.map(cell).join(';')).join('\r\n');
}
