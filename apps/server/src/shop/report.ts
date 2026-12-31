// Rapport des ventes : calcul, puis les mêmes tableaux pour le CSV et le PDF.
import { dayIn, formatMoney, type CurrencyReport, type Lang, type Order, type Product, type ReportAmounts, type ReportGroup, type SalesReport, type T } from '@ologic/shared';
import { paidAt } from './invoice';
import { createPdf, type Column, type Company } from './pdf';

/** Annulées, remboursées et impayées ne sont pas des ventes. */
const SOLD = new Set(['paid', 'ready', 'shipped', 'done']);
const ONLINE = { stripe: 'Stripe', paypal: 'PayPal', square: 'Square' } as const;

export interface ReportOptions { from: string; to: string; group: ReportGroup; timeZone: string }

const amounts = (): ReportAmounts => ({ sales: 0, cost: 0, profit: 0 });
const entry = <V>(map: Map<string, V>, key: string, create: () => V): V => map.get(key) ?? map.set(key, create()).get(key)!;

function currencyAccumulator(currency: string) {
  return {
    currency,
    summary: { ...amounts(), orders: 0, subtotal: 0, discount: 0, shipping: 0, taxes: [], total: 0, unknownSales: 0, estimatedCost: 0 } as CurrencyReport['summary'],
    taxes: new Map<string, CurrencyReport['summary']['taxes'][number]>(),
    products: new Map<string, CurrencyReport['products'][number]>(),
    periods: new Map<string, CurrencyReport['periods'][number]>(),
    payments: new Map<string, CurrencyReport['payments'][number]>(),
  };
}

/** Les commandes payées entre `from` et `to` inclus, au jour du paiement dans le fuseau du site. */
export function salesReport(orders: Order[], products: Product[], { from, to, group, timeZone }: ReportOptions): SalesReport {
  const current = new Map(products.map((p) => [p._id, p]));
  const found = new Map<string, ReturnType<typeof currencyAccumulator>>();
  const sold = orders
    .flatMap((o) => {
      const at = SOLD.has(o.status) ? paidAt(o) : null;
      const day = at ? dayIn(timeZone, new Date(at)) : '';
      return day && day >= from && day <= to ? [{ o, day }] : [];
    })
    .sort((a, b) => a.day.localeCompare(b.day));

  for (const { o, day } of sold) {
    const c = entry(found, o.currency, () => currencyAccumulator(o.currency));
    const { summary } = c;
    const period = entry(c.periods, group === 'month' ? day.slice(0, 7) : day, () => ({ ...amounts(), period: group === 'month' ? day.slice(0, 7) : day, orders: 0, total: 0 }));
    const label = o.payment.method === 'offline' ? o.payment.label : ONLINE[o.payment.method];
    const payment = entry(c.payments, label, () => ({ label, orders: 0, total: 0 }));
    for (const x of [summary, period, payment]) {
      x.orders++;
      x.total += o.totals.total;
    }
    summary.subtotal += o.totals.subtotal;
    summary.discount += o.totals.discount;
    summary.shipping += o.totals.shipping;
    for (const x of o.totals.taxes) entry(c.taxes, `${x.name}|${x.rate}`, () => ({ name: x.name, rate: x.rate, amount: 0 })).amount += x.amount;

    // Le rabais est réparti au prorata; les arrondis cumulés gardent le total exact.
    let gross = 0;
    let taken = 0;
    for (const l of o.lines) {
      gross += l.unitPrice * l.qty;
      const upTo = o.totals.subtotal ? Math.round((o.totals.discount * gross) / o.totals.subtotal) : 0;
      const sales = l.unitPrice * l.qty - (upTo - taken);
      taken = upTo;

      const product = current.get(l.productId);
      // Commande sans coûtant figé : celui d'aujourd'hui, à titre d'estimation.
      const fallback = l.cost ? 0 : (l.variantId ? product?.variants.find((v) => v.id === l.variantId)?.cost : product?.cost) ?? 0;
      const unit = l.cost || fallback;
      const cost = unit * l.qty;

      const name = `${l.name}${l.variantName ? ` — ${l.variantName}` : ''}`;
      const row = entry(c.products, `${l.productId}_${l.variantId}`, () => ({ ...amounts(), name, quantity: 0, unknownSales: 0, estimated: false }));
      row.name = name;
      row.quantity += l.qty;
      row.estimated ||= fallback > 0;
      if (fallback) summary.estimatedCost += cost;
      for (const x of [summary, row, period]) {
        x.sales += sales;
        x.cost += cost;
        if (unit) x.profit += sales - cost;
      }
      if (!unit) {
        summary.unknownSales += sales;
        row.unknownSales += sales;
      }
    }
  }

  return {
    from, to, group,
    currencies: [...found.values()].map(({ currency, summary, taxes, products: rows, periods, payments }) => ({
      currency,
      summary: { ...summary, taxes: [...taxes.values()] },
      products: [...rows.values()].sort((a, b) => b.sales - a.sales),
      periods: [...periods.values()],
      payments: [...payments.values()].sort((a, b) => b.total - a.total),
    })),
  };
}

export interface ReportTable { title: string; head: string[]; rows: string[][]; widths: number[] }

/** `money` rend un nombre simple pour le CSV, un montant avec devise pour le PDF. */
export function reportTables(c: CurrencyReport, group: ReportGroup, t: T, money: (cents: number) => string, number: (value: number) => string = String): ReportTable[] {
  const s = c.summary;
  const margin = s.sales > s.unknownSales ? `${number(Math.round((1000 * s.profit) / (s.sales - s.unknownSales)) / 10)} %` : '';
  return [
    {
      title: t('Sommaire'), head: [t('Élément'), t('Montant')], widths: [3, 1],
      rows: [
        [t('Commandes'), String(s.orders)],
        [t('Sous-total'), money(s.subtotal)],
        [t('Rabais'), money(s.discount)],
        [t('Ventes après rabais'), money(s.sales)],
        [t('Frais de livraison'), money(s.shipping)],
        ...s.taxes.map((x) => [`${x.name} (${number(x.rate)} %)`, money(x.amount)]),
        [t('Total encaissé'), money(s.total)],
        [t('Coûtant'), money(s.cost)],
        ...(s.estimatedCost ? [[t('dont coûtant estimé'), money(s.estimatedCost)]] : []),
        ...(s.unknownSales ? [[t('Ventes sans coûtant, exclues du profit'), money(s.unknownSales)]] : []),
        [t('Profit'), money(s.profit)],
        [t('Marge'), margin],
      ],
    },
    {
      title: t('Par produit'), head: [t('Article'), t('Qté'), t('Ventes'), t('Coûtant'), t('Profit')], widths: [4, 1, 2, 2, 2],
      rows: c.products.map((p) => [`${p.name}${p.estimated ? ' *' : ''}`, String(p.quantity), money(p.sales), money(p.cost), p.unknownSales === p.sales && p.sales ? '—' : money(p.profit)]),
    },
    {
      title: group === 'month' ? t('Par mois') : t('Par jour'), head: [t('Période'), t('Commandes'), t('Total encaissé'), t('Ventes'), t('Coûtant'), t('Profit')], widths: [2, 1.5, 2, 2, 2, 2],
      rows: c.periods.map((p) => [p.period, String(p.orders), money(p.total), money(p.sales), money(p.cost), money(p.profit)]),
    },
    {
      title: t('Par mode de paiement'), head: [t('Paiement'), t('Commandes'), t('Total encaissé')], widths: [3, 1, 1],
      rows: c.payments.map((p) => [p.label, String(p.orders), money(p.total)]),
    },
  ];
}

export function reportCsvRows(report: SalesReport, t: T): unknown[][] {
  const money = (cents: number) => (cents / 100).toFixed(2);
  return [
    [t('Rapport des ventes'), report.from, report.to],
    ...report.currencies.flatMap((c) => reportTables(c, report.group, t, money).flatMap((table) => [[], [`${table.title} (${c.currency})`], table.head, ...table.rows])),
  ];
}

export function reportPdf(report: SalesReport, from: Company, lang: Lang, t: T): Promise<Buffer> {
  const title = t('Rapport des ventes');
  const pdf = createPdf(title, lang);
  pdf.header(from, title, [t('Du {from} au {to}', { from: report.from, to: report.to })]);
  if (!report.currencies.length) pdf.text(t('Aucune vente sur cette période.'));
  for (const c of report.currencies) {
    for (const table of reportTables(c, report.group, t, (cents) => formatMoney(cents, c.currency, lang), (value) => value.toLocaleString(lang === 'en' ? 'en-CA' : 'fr-CA'))) {
      // Un titre ne reste pas seul au bas d'une page.
      pdf.room(80);
      pdf.space();
      pdf.text(report.currencies.length > 1 ? `${table.title} (${c.currency})` : table.title, { bold: true, size: 12 });
      pdf.space(4);
      const total = table.widths.reduce((a, b) => a + b);
      const columns: Column[] = table.head.map((label, i) => ({ label, width: (pdf.width * table.widths[i]!) / total, right: i > 0 }));
      pdf.table(columns, table.rows);
    }
    pdf.space(8);
    if (c.products.some((p) => p.estimated)) pdf.text(t('* Coûtant estimé d’après la fiche produit actuelle.'), { grey: true, size: 8 });
  }
  return pdf.end();
}
