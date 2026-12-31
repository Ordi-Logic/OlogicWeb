// Rapport des ventes : calcul, puis les mêmes tableaux pour le CSV et le PDF.
import { dayIn, formatMoney, promoBase, type CurrencyReport, type Lang, type Order, type Product, type ReportAmounts, type ReportChoices, type ReportFilters, type ReportGroup, type SalesReport, type T } from '@ologic/shared';
import { paidAt } from './invoice';
import { createPdf, type Column, type Company } from './pdf';

/** Annulées, remboursées et impayées ne sont pas des ventes. */
const SOLD = new Set(['paid', 'ready', 'shipped', 'done']);
const ONLINE = { stripe: 'Stripe', paypal: 'PayPal', square: 'Square' } as const;

export interface ReportOptions {
  from: string;
  to: string;
  group: ReportGroup;
  timeZone: string;
  /** Identifiant d'un produit, toutes variantes comprises. */
  product?: string;
  /** Catégorie actuelle du produit : la commande ne la garde pas. */
  category?: string;
  /** Libellé du mode de paiement. */
  payment?: string;
}

const paymentLabel = ({ payment }: Order) => (payment.method === 'offline' ? payment.label : ONLINE[payment.method]);

/** Les produits actuels et ceux, supprimés depuis, qui figurent dans une commande. */
export function reportChoices(orders: Order[], products: Product[]): ReportChoices {
  const sold = orders.filter((o) => SOLD.has(o.status));
  const names = new Map([...sold.flatMap((o) => o.lines.map((l) => [l.productId, l.name] as const)), ...products.map((p) => [p._id, p.name] as const)]);
  const sorted = (values: string[]) => [...new Set(values.filter(Boolean))].sort((a, b) => a.localeCompare(b, 'fr'));
  return {
    products: [...names].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label, 'fr')),
    categories: sorted(products.map((p) => p.category)),
    payments: sorted(sold.map(paymentLabel)),
  };
}

const amounts = (): ReportAmounts => ({ sales: 0, cost: 0, profit: 0 });
const entry = <V>(map: Map<string, V>, key: string, create: () => V): V => map.get(key) ?? map.set(key, create()).get(key)!;

function currencyAccumulator(currency: string) {
  return {
    currency,
    summary: { ...amounts(), orders: 0, subtotal: 0, discount: 0, shipping: 0, taxes: [], total: 0, donations: 0, unknownSales: 0, estimatedCost: 0 } as CurrencyReport['summary'],
    taxes: new Map<string, CurrencyReport['summary']['taxes'][number]>(),
    products: new Map<string, CurrencyReport['products'][number]>(),
    periods: new Map<string, CurrencyReport['periods'][number]>(),
    payments: new Map<string, CurrencyReport['payments'][number]>(),
  };
}

/** Les commandes payées entre `from` et `to` inclus, au jour du paiement dans le fuseau du site. */
export function salesReport(orders: Order[], products: Product[], { from, to, group, timeZone, product, category, payment: method }: ReportOptions): SalesReport {
  const current = new Map(products.map((p) => [p._id, p]));
  const byItem = Boolean(product || category);
  const wanted = (id: string) => (!product || id === product) && (!category || current.get(id)?.category === category);
  const found = new Map<string, ReturnType<typeof currencyAccumulator>>();
  const sold = orders
    .flatMap((o) => {
      const at = SOLD.has(o.status) ? paidAt(o) : null;
      const day = at ? dayIn(timeZone, new Date(at)) : '';
      const kept = day && day >= from && day <= to && (!method || paymentLabel(o) === method) && (!byItem || o.lines.some((l) => wanted(l.productId)));
      return kept ? [{ o, day }] : [];
    })
    .sort((a, b) => a.day.localeCompare(b.day));

  for (const { o, day } of sold) {
    const c = entry(found, o.currency, () => currencyAccumulator(o.currency));
    const { summary } = c;
    const period = entry(c.periods, group === 'month' ? day.slice(0, 7) : day, () => ({ ...amounts(), period: group === 'month' ? day.slice(0, 7) : day, orders: 0, total: 0 }));
    const label = paymentLabel(o);
    const payment = entry(c.payments, label, () => ({ label, orders: 0, total: 0 }));
    for (const x of [summary, period, payment]) {
      x.orders++;
      if (!byItem) x.total += o.totals.total;
    }
    if (!byItem) {
      summary.subtotal += o.totals.subtotal;
      summary.discount += o.totals.discount;
      summary.shipping += o.totals.shipping;
      for (const x of o.totals.taxes) entry(c.taxes, `${x.name}|${x.rate}`, () => ({ name: x.name, rate: x.rate, amount: 0 })).amount += x.amount;
    }

    // Le rabais est réparti au prorata; les arrondis cumulés gardent le total exact.
    let gross = 0;
    let taken = 0;
    const discountable = promoBase(o.lines);
    for (const l of o.lines) {
      // Les dons ne sont jamais réduits.
      if (!l.donation) gross += l.unitPrice * l.qty;
      const upTo = discountable ? Math.round((o.totals.discount * gross) / discountable) : 0;
      const sales = l.unitPrice * l.qty - (upTo - taken);
      taken = upTo;
      // Après le prorata, qui porte sur toute la commande.
      if (!wanted(l.productId)) continue;
      if (byItem) {
        summary.subtotal += l.unitPrice * l.qty;
        summary.discount += l.unitPrice * l.qty - sales;
      }

      const product = current.get(l.productId);
      // Commande sans coûtant figé : celui d'aujourd'hui, à titre d'estimation.
      const fallback = l.cost || l.donation ? 0 : (l.variantId ? product?.variants.find((v) => v.id === l.variantId)?.cost : product?.cost) ?? 0;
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
        // Un don n'a pas de coûtant : il est tout entier un profit.
        if (unit || l.donation) x.profit += sales - cost;
      }
      if (l.donation) summary.donations += sales;
      else if (!unit) {
        summary.unknownSales += sales;
        row.unknownSales += sales;
      }
    }
  }

  const filters: ReportFilters = {
    ...(product ? { product: reportChoices(orders, products).products.find((p) => p.value === product)?.label ?? product } : {}),
    ...(category ? { category } : {}),
    ...(method ? { payment: method } : {}),
  };
  return {
    from, to, group, filters,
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
export function reportTables(c: CurrencyReport, { group, filters }: Pick<SalesReport, 'group' | 'filters'>, t: T, money: (cents: number) => string, number: (value: number) => string = String): ReportTable[] {
  const s = c.summary;
  const margin = s.sales > s.unknownSales ? `${number(Math.round((1000 * s.profit) / (s.sales - s.unknownSales)) / 10)} %` : '';
  const byItem = Boolean(filters.product || filters.category);
  // Un filtre par article retire les montants qui portent sur la commande entière.
  const whole = <V>(...values: V[]) => (byItem ? [] : values);
  const tables: ReportTable[] = [
    {
      title: t('Sommaire'), head: [t('Élément'), t('Montant')], widths: [3, 1],
      rows: [
        [t('Commandes'), String(s.orders)],
        ...(byItem ? [[t('Quantité vendue'), String(c.products.reduce((n, p) => n + p.quantity, 0))]] : []),
        [t('Sous-total'), money(s.subtotal)],
        [t('Rabais'), money(s.discount)],
        [t('Ventes après rabais'), money(s.sales)],
        ...(s.donations ? [[t('dont dons'), money(s.donations)]] : []),
        ...whole([t('Frais de livraison'), money(s.shipping)]),
        ...s.taxes.map((x) => [`${x.name} (${number(x.rate)} %)`, money(x.amount)]),
        ...whole([t('Total encaissé'), money(s.total)]),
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
      title: group === 'month' ? t('Par mois') : t('Par jour'), head: [t('Période'), t('Commandes'), ...whole(t('Total encaissé')), t('Ventes'), t('Coûtant'), t('Profit')], widths: [2, 1.5, ...whole(2), 2, 2, 2],
      rows: c.periods.map((p) => [p.period, String(p.orders), ...whole(money(p.total)), money(p.sales), money(p.cost), money(p.profit)]),
    },
    ...whole<ReportTable>({
      title: t('Par mode de paiement'), head: [t('Paiement'), t('Commandes'), t('Total encaissé')], widths: [3, 1, 1],
      rows: c.payments.map((p) => [p.label, String(p.orders), money(p.total)]),
    }),
  ];
  return tables;
}

/** « Produit : Planche », une ligne par filtre actif. */
const filterLines = ({ product, category, payment }: ReportFilters, t: T) =>
  [[t('Produit'), product], [t('Catégorie'), category], [t('Paiement'), payment]].flatMap(([name, value]) => (value ? [`${name} : ${value}`] : []));

export function reportCsvRows(report: SalesReport, t: T): unknown[][] {
  const money = (cents: number) => (cents / 100).toFixed(2);
  return [
    [t('Rapport des ventes'), report.from, report.to],
    ...filterLines(report.filters, t).map((line) => [line]),
    ...report.currencies.flatMap((c) => reportTables(c, report, t, money).flatMap((table) => [[], [`${table.title} (${c.currency})`], table.head, ...table.rows])),
  ];
}

export function reportPdf(report: SalesReport, from: Company, lang: Lang, t: T): Promise<Buffer> {
  const title = t('Rapport des ventes');
  const pdf = createPdf(title, lang);
  pdf.header(from, title, [t('Du {from} au {to}', { from: report.from, to: report.to }), ...filterLines(report.filters, t)]);
  if (!report.currencies.length) pdf.text(t('Aucune vente sur cette période.'));
  for (const c of report.currencies) {
    for (const table of reportTables(c, report, t, (cents) => formatMoney(cents, c.currency, lang), (value) => value.toLocaleString(lang === 'en' ? 'en-CA' : 'fr-CA'))) {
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
    if (report.filters.product || report.filters.category) pdf.text(t('Les taxes et la livraison portent sur la commande entière : elles sont exclues d’un rapport filtré par article.'), { grey: true, size: 8 });
    if (c.products.some((p) => p.estimated)) pdf.text(t('* Coûtant estimé d’après la fiche produit actuelle.'), { grey: true, size: 8 });
  }
  return pdf.end();
}
