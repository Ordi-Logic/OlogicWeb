import { describe, expect, it } from 'vitest';
import { priceOrder, priceRange, promoProblem, zProduct, zPromo, type Tax } from '../../packages/shared/src';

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
