import { describe, expect, it } from 'vitest';
import { salesReport } from '../../apps/server/src/shop/report';
import { priceOrder, priceRange, promoProblem, zProduct, zPromo, type Order, type Tax } from '../../packages/shared/src';

const taxes: Tax[] = [
  { id: 'tps', name: 'TPS', rate: 5, number: '', onShipping: true },
  { id: 'tvq', name: 'TVQ', rate: 9.975, number: '', onShipping: true },
];
const line = (unitPrice: number, qty = 1, taxable = true, shippable = true) => ({ unitPrice, qty, taxable, shippable });

describe('calcul d’une commande', () => {
  it('arrondit chaque taxe sur son total, livraison comprise', () => {
    const totals = priceOrder([line(1999, 3)], { shipping: 1200, taxes });
    expect(totals.taxes.map((t) => t.amount)).toEqual([360, 718]);
    expect(totals.total).toBe(5997 + 1200 + 360 + 718);
  });
  it('répartit le rabais entre les articles taxables et les autres', () => {
    const totals = priceOrder([line(1000), line(1000, 1, false)], { promo: { type: 'percent', value: 10 }, taxes: [taxes[0]!] });
    expect(totals).toMatchObject({ subtotal: 2000, discount: 200, total: 1800 + 45 });
  });
  it('ne compte pas les dons pour le rabais ni la livraison gratuite', () => {
    const gift = { ...line(10000, 1, false, false), donation: true };
    const totals = priceOrder([gift, line(2000)], { promo: { type: 'amount', value: 5000 }, shipping: 1000, freeShippingFrom: 1500, taxes: [taxes[0]!] });
    expect(totals).toMatchObject({ subtotal: 12000, discount: 2000, shipping: 1000, total: 10000 + 1000 + 50 });
  });
  it('ne rabat jamais plus que le sous-total', () => {
    expect(priceOrder([line(500)], { promo: { type: 'amount', value: 2000 } }).total).toBe(0);
  });
  it('juge la livraison gratuite après rabais et ne facture rien à livrer pour un service', () => {
    expect(priceOrder([line(5000)], { shipping: 1000, freeShippingFrom: 5000 }).shipping).toBe(0);
    expect(priceOrder([line(5000)], { shipping: 1000, freeShippingFrom: 5000, promo: { type: 'amount', value: 1 } }).shipping).toBe(1000);
    expect(priceOrder([line(5000, 1, true, false)], { shipping: 1000 }).shipping).toBe(0);
  });
});

describe('produits et codes promo', () => {
  it('donne le prix le plus bas des variantes', () => {
    const product = zProduct.parse({ _id: 'p', name: 'Tasse', slug: 'tasse', price: 100, variants: [{ id: 'a', name: 'A', price: 1500 }, { id: 'b', name: 'B', price: 1200 }] });
    expect(priceRange(product)).toEqual({ from: 1200, varies: true });
  });
  it('met le code en majuscules et refuse un code expiré, épuisé ou sous le minimum', () => {
    const promo = zPromo.parse({ _id: 'p', code: ' ete10 ', value: 10, endDate: '2027-01-31', maxUses: 1, minSubtotal: 1000 });
    expect(promo.code).toBe('ETE10');
    expect(promoProblem(promo, 2000, '2027-01-31')).toBeNull();
    expect(promoProblem(promo, 2000, '2027-02-01')).not.toBeNull();
    expect(promoProblem({ ...promo, uses: 1 }, 2000, '2027-01-01')).not.toBeNull();
    expect(promoProblem(promo, 999, '2027-01-01')).not.toBeNull();
    expect(zPromo.safeParse({ _id: 'p', code: 'TROP', value: 101 }).success).toBe(false);
  });
});

describe('rapport des ventes', () => {
  const order = (values: Partial<Order>, at = '2026-03-10T15:00:00.000Z'): Order => ({
    _id: 'o', number: 1001, status: 'paid', customer: { name: 'Ada', email: 'ada@test.ca' }, address: null, shippingMethod: null, currency: 'CAD', promoCode: '', note: '', tracking: '', createdAt: at,
    payment: { method: 'offline', label: 'Virement' }, history: [{ at, status: 'paid', by: '' }],
    lines: [], totals: { subtotal: 0, discount: 0, shipping: 0, taxes: [], total: 0 }, ...values,
  });
  const sold = (productId: string, unitPrice: number, qty: number, cost?: number) =>
    ({ ...line(unitPrice, qty), productId, variantId: '', name: productId, variantName: '', sku: '', answers: [], files: [], ...(cost && { cost }) });
  const options = { from: '2026-03-01', to: '2026-03-31', group: 'day' as const, timeZone: 'America/Toronto' };

  it('répartit le rabais, estime le coûtant manquant et écarte du profit ce qui n’en a aucun', () => {
    const products = [zProduct.parse({ _id: 'b', name: 'b', slug: 'b', cost: 300 })];
    const totals = { subtotal: 3000, discount: 300, shipping: 1000, taxes: [{ name: 'TPS', rate: 5, number: '', amount: 185 }], total: 3885 };
    const report = salesReport([order({ lines: [sold('a', 1000, 1, 400), sold('b', 500, 2), sold('c', 1000, 1)], totals })], products, options);
    expect(report.currencies[0]!.summary).toMatchObject({ orders: 1, sales: 2700, cost: 1000, profit: 500 + 300, unknownSales: 900, estimatedCost: 600, taxes: [{ name: 'TPS', amount: 185 }] });
    expect(report.currencies[0]!.products.find((p) => p.name === 'b')).toMatchObject({ quantity: 2, profit: 300, estimated: true });
  });

  it('filtre par produit sans reprendre les montants de la commande entière', () => {
    const totals = { subtotal: 2000, discount: 200, shipping: 1000, taxes: [{ name: 'TPS', rate: 5, number: '', amount: 140 }], total: 2940 };
    const orders = [order({ lines: [sold('a', 1000, 1, 400), sold('b', 1000, 1, 300)], totals }), order({ lines: [sold('b', 1000, 1, 300)] })];
    const report = salesReport(orders, [], { ...options, product: 'a' });
    expect(report.currencies[0]!.summary).toMatchObject({ orders: 1, subtotal: 1000, discount: 100, sales: 900, profit: 500, shipping: 0, taxes: [], total: 0 });
    expect(report.currencies[0]!.products).toHaveLength(1);
    expect(salesReport(orders, [], { ...options, payment: 'Inconnu' }).currencies).toEqual([]);
  });

  it('date les ventes du paiement dans le fuseau du site et ignore les autres', () => {
    const lines = [sold('a', 1000, 1, 400)];
    const orders = [
      order({ lines }, '2026-04-01T02:00:00.000Z'),
      order({ lines }, '2026-03-01T02:00:00.000Z'),
      order({ lines, status: 'refunded' }),
      order({ lines, status: 'pending', history: [] }),
    ];
    const report = salesReport(orders, [], options);
    expect(report.currencies[0]!.periods.map((p) => p.period)).toEqual(['2026-03-31']);
    expect(salesReport(orders, [], { ...options, group: 'month' }).currencies[0]!.periods[0]).toMatchObject({ period: '2026-03', orders: 1, profit: 600 });
  });
});
