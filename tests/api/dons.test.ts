import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PASSWORD, startApp, type TestApp } from './helpers';

let t: TestApp;
let session: string;
beforeAll(async () => {
  t = await startApp();
  const res = await t.app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: 'admin@test.ca', password: PASSWORD } });
  session = String([res.headers['set-cookie']].flat()[0]).split(';')[0]!;
  await t.admin('PUT', '/api/shop/settings', {
    shippingMethods: [{ id: 'poste', label: 'Poste', price: 1000 }],
    freeShippingFrom: 5000,
    taxes: [{ id: 'tps', name: 'TPS', rate: 10 }],
    offlineMethods: [{ id: 'interac', label: 'Interac' }],
  });
});
afterAll(() => t.stop());

let visitors = 0;
function member() {
  const remoteAddress = `10.1.0.${++visitors}`;
  const jar = new Map([session.split('=', 2) as [string, string]]);
  return async (method: 'GET' | 'POST', url: string, body?: Record<string, string>) => {
    const res = await t.app.inject({
      method, url, remoteAddress, payload: body && new URLSearchParams(body).toString(),
      headers: { cookie: [...jar].map((c) => c.join('=')).join('; '), ...(body && { 'content-type': 'application/x-www-form-urlencoded' }) },
    });
    for (const c of res.cookies) if (c.value) jar.set(c.name, c.value); else jar.delete(c.name);
    return res;
  };
}
const product = async (values: Record<string, unknown>) => {
  const res = await t.admin('POST', '/api/products', { status: 'published', ...values });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body as { _id: string; slug: string };
};
const gift = () => product({ name: 'Don au club', kind: 'don', donation: { amounts: [1000, 2500], min: 500 }, price: 999, taxable: true, shippable: true, trackStock: true, handout: true });
const lastOrder = async () => (await t.admin('GET', '/api/orders')).body[0];

describe('dons', () => {
  it('retire ce qu’un don n’a pas et montre les montants', async () => {
    const p = await gift();
    expect(p).toMatchObject({ price: 0, taxable: false, shippable: false, trackStock: false, handout: false, variants: [] });
    const page = await t.anon('GET', `/boutique/produit/${p.slug}`);
    expect(page.body).toContain('value="2500"');
    expect(page.body).toContain('Faire un don');
    expect(page.body).not.toContain('name="qty"');
    expect((await t.anon('GET', '/boutique')).body).toContain('Montant libre');
  });

  it('refuse un montant sous le minimum ou illisible', async () => {
    const p = await gift();
    const b = member();
    for (const body of <Record<string, string>[]>[{ amount: '499' }, { other: '4.99' }, { other: 'beaucoup' }, { other: '-10' }, {}, { amount: '1000.5' }])
      expect((await b('POST', `/boutique/produit/${p.slug}`, body)).statusCode, JSON.stringify(body)).toBe(400);
  });

  it('commande le montant choisi, sans taxes, livraison ni rabais', async () => {
    const don = await gift();
    const mug = await product({ name: 'Tasse', price: 2000 });
    await t.admin('POST', '/api/promos', { code: 'MOITIE', value: 50 });
    const b = member();
    // Le montant saisi l'emporte sur le montant proposé, et la quantité reste de 1.
    expect((await b('POST', `/boutique/produit/${don.slug}`, { amount: '1000', other: '40', qty: '5' })).statusCode).toBe(303);
    await b('POST', `/boutique/produit/${mug.slug}`, { qty: '1' });
    await b('POST', '/boutique/panier', { promo: 'MOITIE' });
    const res = await b('POST', '/boutique/commander', { name: 'Ada', email: 'ada@test.ca', shipping: 'poste', line1: '1 rue A', city: 'Québec', region: 'QC', postal: 'G1G 1G1', country: 'Canada', payment: 'offline:interac' });
    expect(res.statusCode, res.body).toBe(303);
    const order = await lastOrder();
    // Tasse : 20 $ moins 10 $, livraison 10 $ (le don ne la rend pas gratuite), taxe de 10 % sur 20 $.
    expect(order.totals).toMatchObject({ subtotal: 6000, discount: 1000, shipping: 1000, total: 6200 });
    expect(order.lines[0]).toMatchObject({ unitPrice: 4000, qty: 1, donation: true });

    expect((await t.admin('POST', `/api/orders/${order._id}/status`, { status: 'paid' })).status).toBe(200);
    const report = (await t.admin('GET', '/api/shop/report')).body.currencies[0];
    expect(report.summary).toMatchObject({ sales: 5000, donations: 4000, profit: 4000, unknownSales: 1000 });
  });
});
