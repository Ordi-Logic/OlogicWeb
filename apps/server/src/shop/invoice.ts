// Facture d'une commande payée, produite à la demande à partir de la commande et de l'entreprise actuelle.
import { createT, dayIn, formatMoney, type Lang, type Order } from '@ologic/shared';
import { createPdf, type Company } from './pdf';

/** Date du paiement, ou `null` si la commande n'a jamais été payée : elle n'a pas de facture. */
export const paidAt = (order: Pick<Order, 'history'>) => order.history.findLast((h) => h.status === 'paid')?.at ?? null;

export const invoiceName = (order: Pick<Order, 'number'>, lang: Lang) => `${lang === 'en' ? 'invoice' : 'facture'}-${order.number}.pdf`;

export function invoicePdf(order: Order, from: Company, lang: Lang, timeZone: string): Promise<Buffer> {
  const t = createT(lang);
  const money = (cents: number) => formatMoney(cents, order.currency, lang);
  const title = t('Facture n° {n}', { n: order.number });
  const pdf = createPdf(title, lang);
  pdf.header(from, t('Facture|document'), [
    t('N° {n}', { n: order.number }),
    t('Date : {date}', { date: dayIn(timeZone, new Date(paidAt(order) ?? order.createdAt)) }),
    ...(order.status === 'refunded' ? [t('Remboursée')] : []),
  ]);

  const { customer, address } = order;
  pdf.text(t('Facturé à'), { bold: true });
  for (const line of [
    customer.name,
    ...(address ? [address.line1, address.line2, `${address.city} ${address.region} ${address.postal}`, address.country] : []),
    customer.email,
    customer.phone,
  ]) if (line) pdf.text(line);
  pdf.space(16);

  const amount = 90;
  pdf.table(
    [{ label: t('Article'), width: pdf.width - 2 * amount - 50 }, { label: t('Qté'), width: 50, right: true }, { label: t('Prix unitaire'), width: amount, right: true }, { label: t('Montant'), width: amount, right: true }],
    order.lines.map((l) => [`${l.name}${l.variantName ? ` — ${l.variantName}` : ''}${l.sku ? `\n${l.sku}` : ''}`, String(l.qty), money(l.unitPrice), money(l.unitPrice * l.qty)]),
  );
  pdf.space(8);

  const { totals } = order;
  const sums = (rows: string[][], bold = false) => pdf.table([{ label: '', width: pdf.width - amount, right: true }, { label: '', width: amount, right: true }], rows, { bold });
  sums([
    [t('Sous-total'), money(totals.subtotal)],
    ...(totals.discount > 0 ? [[`${t('Rabais')}${order.promoCode ? ` (${order.promoCode})` : ''}`, `-${money(totals.discount)}`]] : []),
    ...(order.shippingMethod ? [[order.shippingMethod.label, money(totals.shipping)]] : []),
    ...totals.taxes.map((x) => [`${x.name} (${x.rate.toLocaleString(lang === 'en' ? 'en-CA' : 'fr-CA')} %)${x.number ? ` — ${x.number}` : ''}`, money(x.amount)]),
  ]);
  sums([[t('Total'), money(totals.total)]], true);
  pdf.space(16);
  pdf.text(`${t('Paiement')} : ${order.payment.label}`);
  if (from.note) {
    pdf.space();
    pdf.text(from.note, { grey: true });
  }
  return pdf.end();
}
