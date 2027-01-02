import { createHmac } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { solves } from '../../apps/server/src/captcha';
import { openFiles } from '../../apps/server/src/store';
import { migrate } from '../../apps/server/src/store/migrate';
import { licenseKey, testKeys } from '../license';
import type { Mail } from '../../apps/server/src/mail';
import { saveMedia } from '../../apps/server/src/routes/media';
import { startApp, PASSWORD, type TestApp } from './helpers';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhWpiGQAAAABJRU5ErkJggg==', 'base64');
const WEBHOOK_SECRET = 'whsec_essai';

/* ---------- Faux Stripe, PayPal et Square ---------- */
const calls: { url: string; body: string; headers: Record<string, string> }[] = [];
const sessions = new Map<string, Record<string, unknown>>();
const paypalOrders = new Map<string, Record<string, any>>(); // eslint-disable-line @typescript-eslint/no-explicit-any
let nextId = 0;
let verified = 'SUCCESS';
const links = new Map<string, { id: string; order_id: string; url: string; note: string; money: { amount: number; currency: string }; deleted?: boolean; paid?: boolean }>();
const linkOf = (orderId: string) => [...links.values()].find((l) => l.order_id === orderId)!;
const squarePaid = (l: ReturnType<typeof linkOf>, values: object = {}) => ({ id: `PAY_${l.id}`, status: 'COMPLETED', amount_money: l.money, note: l.note, ...values });
function fakeSquare(url: string, method: string, body: string): Response {
  const path = url.split('/v2/')[1]!;
  const last = path.split('/').at(-1)!;
  if (path.startsWith('locations/')) return Response.json({ location: { id: 'LOC1', currency: 'CAD' } });
  if (method === 'POST') {
    const sent = JSON.parse(body);
    const id = `L${++nextId}`;
    links.set(id, { id, order_id: `SQ${id}`, url: `https://sandbox.square.link/u/${id}`, note: sent.payment_note, money: sent.quick_pay.price_money });
    return Response.json({ payment_link: links.get(id) });
  }
  if (path.startsWith('online-checkout/')) {
    if (method === 'DELETE') links.get(last)!.deleted = true;
    return Response.json({ payment_link: links.get(last) });
  }
  if (path.startsWith('payments/')) return Response.json({ payment: squarePaid(links.get(last.slice(4))!) });
  const l = linkOf(last);
  return Response.json({ order: { id: l.order_id, state: l.deleted ? 'CANCELED' : l.paid ? 'COMPLETED' : 'DRAFT', tenders: l.paid ? [{ id: `PAY_${l.id}`, payment_id: `PAY_${l.id}` }] : [] } });
}
const fetchShop = (async (input: string, init: RequestInit = {}) => {
  const url = String(input);
  const body = String(init.body ?? '');
  calls.push({ url, body, headers: (init.headers ?? {}) as Record<string, string> });
  if (url.startsWith('https://api.stripe.com/')) {
    if (init.method === 'POST') {
      const form = new URLSearchParams(body);
      const id = `cs_${++nextId}`;
      sessions.set(id, { id, status: 'open', payment_status: 'unpaid', url: `https://checkout.stripe.com/${id}`, amount_total: Number(form.get('line_items[0][price_data][unit_amount]')), currency: form.get('line_items[0][price_data][currency]'), client_reference_id: form.get('client_reference_id') });
      return Response.json(sessions.get(id));
    }
    return Response.json(sessions.get(url.split('/').at(-1)!));
  }
  if (url.startsWith('https://connect.squareup')) return fakeSquare(url, init.method ?? 'GET', body);
  if (url.endsWith('/v1/oauth2/token')) return Response.json({ access_token: 'jeton' });
  if (url.endsWith('/verify-webhook-signature')) return Response.json({ verification_status: verified });
  if (url.endsWith('/v2/checkout/orders')) {
    const id = `PP${++nextId}`;
    paypalOrders.set(id, { id, status: 'CREATED', purchase_units: [{ ...JSON.parse(body).purchase_units[0] }] });
    return Response.json({ id, links: [{ rel: 'payer-action', href: `https://www.sandbox.paypal.com/checkoutnow?token=${id}` }] });
  }
  const found = paypalOrders.get(url.split('/v2/checkout/orders/')[1]!.split('/')[0]!)!;
  if (url.endsWith('/capture')) {
    found.status = 'COMPLETED';
    found.purchase_units[0].payments = { captures: [{ id: 'CAP1', status: 'COMPLETED', amount: found.purchase_units[0].amount }] };
  }
  return Response.json(found);
}) as unknown as typeof fetch;

let t: TestApp;
const mails: Mail[] = [];
let session: string;

beforeAll(async () => {
  t = await startApp({ PUBLIC_URL: 'https://site.test' }, true, undefined, async (mail) => void mails.push(mail), undefined, fetchShop);
  const res = await t.app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: 'admin@test.ca', password: PASSWORD } });
  session = String([res.headers['set-cookie']].flat()[0]).split(';')[0]!;
  await settings();
});
afterAll(() => t.stop());
beforeEach(() => {
  calls.length = 0;
  verified = 'SUCCESS';
});

const settings = async (values: object = {}) =>
  expect((await t.admin('PUT', '/api/shop/settings', {
    shippingMethods: [{ id: 'poste', label: 'Poste', price: 1000 }, { id: 'ramasse', label: 'Ramassage', price: 0, needsAddress: false }],
    taxes: [{ id: 'tps', name: 'TPS', rate: 5 }],
    offlineMethods: [{ id: 'interac', label: 'Virement Interac', instructions: 'Envoyez à paie@test.ca' }],
    ...values,
  })).status).toBe(200);

async function product(values: Record<string, unknown> = {}, stock?: number) {
  const res = await t.admin('POST', '/api/products', { name: `Tasse ${++nextId}`, price: 2000, status: 'published', ...values, ...(stock !== undefined && { trackStock: true }) });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  if (stock !== undefined) expect((await t.admin('PUT', '/api/shop/stock', { productId: res.body._id, quantity: stock })).status).toBe(200);
  return res.body as { _id: string; slug: string };
}
const stockOf = async (id: string) => (await t.admin('GET', '/api/shop/stock')).body[`${id}_base`];

let visitors = 0;
/** Un navigateur : garde ses témoins d'une requête à l'autre. */
function browser(cookies: string[] = []) {
  // Une adresse par navigateur : la limite de débit compte par adresse.
  const remoteAddress = `10.0.${Math.floor(++visitors / 250)}.${visitors % 250}`;
  const jar = new Map(cookies.map((c) => c.split('=', 2) as [string, string]));
  return async (method: 'GET' | 'POST', url: string, body?: Record<string, string> | FormData, headers: Record<string, string> = {}) => {
    let payload: string | Buffer | undefined;
    if (body instanceof FormData) {
      const encoded = new Response(body);
      headers['content-type'] = encoded.headers.get('content-type')!;
      payload = Buffer.from(await encoded.arrayBuffer());
    } else if (body) {
      headers['content-type'] = 'application/x-www-form-urlencoded';
      payload = new URLSearchParams(body).toString();
    }
    const res = await t.app.inject({ method, url, payload, remoteAddress, headers: { cookie: [...jar].map((c) => c.join('=')).join('; '), ...headers } });
    for (const c of res.cookies) if (c.value) jar.set(c.name, c.value); else jar.delete(c.name);
    return res;
  };
}
type Browser = ReturnType<typeof browser>;
const member = () => browser([session]);

const add = (b: Browser, p: { slug: string }, fields: Record<string, string> = {}) => b('POST', `/boutique/produit/${p.slug}`, { qty: '1', ...fields });
const checkout = (b: Browser, fields: Record<string, string> = {}) =>
  b('POST', '/boutique/commander', { name: 'Ada', email: 'ada@test.ca', shipping: 'ramasse', payment: 'offline:interac', ...fields });
/** Commande un produit et rend l'adresse de suivi et la commande. */
async function order(p: { slug: string }, fields: Record<string, string> = {}, cart: Record<string, string> = {}) {
  const b = member();
  expect((await add(b, p, cart)).statusCode).toBe(303);
  const res = await checkout(b, fields);
  expect(res.statusCode, res.body).toBe(303);
  const path = res.headers.location as string;
  const latest = (await t.admin('GET', '/api/orders')).body[0];
  return { b, path, order: latest };
}
const getOrder = async (id: string) => (await t.admin('GET', `/api/orders/${id}`)).body;

describe('boutique', () => {
  it('ne montre que les produits en vente et calcule les montants sur le serveur', async () => {
    const shown = await product({ name: 'Affiche visible' });
    const draft = await product({ name: 'Secret', status: 'draft' });
    const catalogue = await t.anon('GET', '/boutique');
    expect(catalogue.body).toContain('Affiche visible');
    expect(catalogue.body).not.toContain('Secret');
    expect((await t.anon('GET', `/boutique/produit/${draft.slug}`)).status).toBe(404);
    // Un prix envoyé par le navigateur n'est pas lu.
    const { order: o } = await order(shown, { price: '1', total: '1', shipping: 'poste', line1: '1 rue A', city: 'Québec', postal: 'G1G 1G1', country: 'Canada' }, { price: '1' });
    expect(o.totals).toMatchObject({ subtotal: 2000, shipping: 1000, total: 3150 });
    expect(o.address.city).toBe('Québec');
    expect(o.status).toBe('pending');
  });

  it('montre les instructions de paiement et permet d’annuler', async () => {
    const p = await product({}, 3);
    const { b, path, order: o } = await order(p);
    expect((await b('GET', path)).body).toContain('paie@test.ca');
    expect(await stockOf(p._id)).toBe(2);
    expect((await b('POST', `${path}/annuler`)).statusCode).toBe(303);
    expect((await getOrder(o._id)).status).toBe('cancelled');
    expect(await stockOf(p._id)).toBe(3);
    expect((await t.anon('GET', '/boutique/commande/inconnu')).status).toBe(404);
  });

  it('ne vend le dernier article qu’une fois', async () => {
    const p = await product({}, 1);
    const [a, b] = [member(), member()];
    await add(a, p);
    await add(b, p);
    const results = await Promise.all([checkout(a), checkout(b)]);
    expect(results.map((r) => r.statusCode).sort()).toEqual([303, 409]);
    expect(await stockOf(p._id)).toBe(0);
    expect((await t.anon('GET', `/boutique/produit/${p.slug}`)).body).toContain('Épuisé');
  });

  it('ne fait qu’une commande d’un double envoi', async () => {
    const p = await product();
    const b = member();
    await add(b, p);
    const before = (await t.admin('GET', '/api/orders')).body.length;
    await Promise.all([checkout(b), checkout(b)]);
    expect((await t.admin('GET', '/api/orders')).body.length).toBe(before + 1);
  });

  it('exige la personnalisation et le fichier, et garde le fichier privé', async () => {
    const p = await product({
      fields: [{ id: 'g', name: 'gravure', type: 'text', label: 'Texte à graver', required: true }],
      fileRequests: [{ id: 'logo', label: 'Votre logo', required: true }],
    });
    const b = member();
    const form = (text: string, file?: Buffer, name = 'logo.png') => {
      const data = new FormData();
      data.set('qty', '2');
      data.set('q_gravure', text);
      if (file) data.set('f_logo', new Blob([new Uint8Array(file)]), name);
      return data;
    };
    const post = (data: FormData) => b('POST', `/boutique/produit/${p.slug}`, data);
    expect((await post(form('', PNG))).body).toContain('Texte à graver');
    expect((await post(form('Bonjour'))).statusCode).toBe(400);
    expect((await post(form('Bonjour', Buffer.from('<svg onload="x()"/>'), 'logo.png'))).statusCode).toBe(400);
    expect((await post(form('Bonjour', PNG))).statusCode).toBe(303);
    await checkout(b);
    const o = (await t.admin('GET', '/api/orders')).body[0];
    expect(o.lines[0]).toMatchObject({ qty: 2, answers: [{ label: 'Texte à graver', value: 'Bonjour' }] });
    const file = o.lines[0].files[0];
    expect(file).toMatchObject({ label: 'Votre logo', type: 'image/png', name: 'logo.png' });
    const url = `/api/orders/${o._id}/files/${file.fileId}`;
    expect((await t.admin('GET', url)).headers['content-disposition']).toContain('attachment');
    expect((await t.anon('GET', url)).status).toBe(401);
    expect((await t.anon('GET', `/media/${file.fileId}/logo.png`)).status).toBe(404);
    expect((await t.admin('GET', '/api/media')).body).toEqual([]);
  });

  it('applique un code promo, puis le refuse quand il est épuisé ou expiré', async () => {
    const p = await product();
    expect((await t.admin('POST', '/api/promos', { code: 'un', type: 'amount', value: 500, maxUses: 1 })).status).toBe(200);
    expect((await t.admin('POST', '/api/promos', { code: 'UN', value: 5 })).status).toBe(409);
    expect((await t.admin('POST', '/api/promos', { code: 'vieux', value: 5, endDate: '2020-01-01' })).status).toBe(200);
    const withCode = async (code: string) => {
      const b = member();
      await add(b, p);
      await b('POST', '/boutique/panier', { promo: code });
      return { b, res: await checkout(b) };
    };
    expect((await withCode('un')).res.statusCode).toBe(303);
    expect((await t.admin('GET', '/api/orders')).body[0].totals).toMatchObject({ discount: 500, total: 1575 });
    const again = await withCode('un');
    expect(again.res.statusCode).toBe(409);
    expect((await again.b('GET', '/boutique/panier')).body).toContain('nombre d’utilisations');
    expect((await withCode('vieux')).res.statusCode).toBe(409);
  });

  it('demande la vérification anti-robot à un visiteur', async () => {
    const p = await product();
    const b = browser();
    await add(b, p);
    const json = { accept: 'application/json' };
    const fields = { name: 'Bob', email: 'bob@test.ca', shipping: 'ramasse', payment: 'offline:interac' };
    expect((await b('POST', '/boutique/commander', fields, { ...json })).statusCode).toBe(400);
    const challenge = (await b('GET', '/boutique/panier/captcha')).json();
    let n = 0;
    while (!solves(challenge.id, String(n))) n++;
    const res = await b('POST', '/boutique/commander', { ...fields, _captcha: `${challenge.id}:${n}` }, { ...json });
    expect(res.json().redirect).toMatch(/^\/boutique\/commande\//);
  });

  it('suit les statuts permis', async () => {
    const { order: o } = await order(await product());
    const set = (status: string, tracking?: string) => t.admin('POST', `/api/orders/${o._id}/status`, { status, tracking });
    expect((await set('shipped')).status).toBe(409);
    expect((await set('paid')).status).toBe(200);
    expect((await set('shipped', 'AB123')).body).toMatchObject({ status: 'shipped', tracking: 'AB123' });
    expect((await set('cancelled')).status).toBe(409);
    expect((await t.admin('DELETE', `/api/orders/${o._id}`)).status).toBe(409);
    expect((await t.admin('GET', '/api/orders.csv')).body).toContain('Virement Interac');
  });
});

describe('paiements en ligne', () => {
  beforeAll(async () => {
    expect((await t.admin('PUT', '/api/shop/pay/stripe', { secretKey: 'sk_test_abc', webhookSecret: WEBHOOK_SECRET })).status).toBe(200);
    expect((await t.admin('PUT', '/api/shop/pay/paypal', { clientId: 'client', secret: 'secret-paypal', webhookId: 'WH1' })).status).toBe(200);
    expect((await t.admin('PUT', '/api/shop/pay/square', { accessToken: 'jeton-square', signatureKey: 'cle-square' })).body.square).toEqual({ configured: true, sandbox: true, webhook: true, locationId: 'LOC1' });
  });

  const notify = (event: object, secret = WEBHOOK_SECRET) => {
    const body = JSON.stringify(event);
    const time = Math.floor(Date.now() / 1000);
    const signature = createHmac('sha256', secret).update(`${time}.${body}`).digest('hex');
    return t.app.inject({ method: 'POST', url: '/boutique/webhook/stripe', payload: body, headers: { 'content-type': 'application/json', 'stripe-signature': `t=${time},v1=${signature}` } });
  };
  const completed = (id: string, values: object = {}) => ({ type: 'checkout.session.completed', data: { object: { ...sessions.get(id), status: 'complete', payment_status: 'paid', ...values } } });

  it('ne renvoie jamais les clés, ni à l’administration ni au navigateur de données', async () => {
    const shown = JSON.stringify((await t.admin('GET', '/api/shop/pay')).body);
    expect(shown).not.toContain('sk_test_abc');
    expect(shown).not.toContain('secret-paypal');
    expect(shown).not.toContain('jeton-square');
    expect(shown).not.toContain('cle-square');
    expect((await t.admin('GET', '/api/db/shopPay')).status).toBe(404);
    expect(JSON.stringify((await t.admin('GET', '/api/export?scope=site')).body)).not.toContain('sk_test_abc');
    const editor = await t.addUser('web');
    expect((await editor('GET', '/api/shop/pay')).status).toBe(403);
  });

  it('paie par Stripe : signature exigée, montant vérifié, avis répété sans effet', async () => {
    const { b, path, order: o } = await order(await product(), { payment: 'stripe' });
    const pay = await b('GET', `${path}/payer`);
    expect(pay.headers.location).toMatch(/^https:\/\/checkout\.stripe\.com\//);
    const id = String(pay.headers.location).split('/').at(-1)!;
    // La même session resservira.
    expect((await b('GET', `${path}/payer`)).headers.location).toBe(pay.headers.location);
    // Le retour du client ne prouve rien.
    await b('GET', `${path}?retour=1`);
    expect((await getOrder(o._id)).status).toBe('pending');
    expect((await notify(completed(id), 'whsec_autre')).statusCode).toBe(400);
    expect((await notify(completed(id, { amount_total: 1 }))).statusCode).toBe(200);
    expect((await getOrder(o._id)).status).toBe('pending');
    await notify(completed(id));
    await notify(completed(id));
    const paid = await getOrder(o._id);
    expect(paid.status).toBe('paid');
    expect(paid.history.map((h: { status: string }) => h.status)).toEqual(['pending', 'paid']);
  });

  it('refuse d’écraser des réglages changés depuis leur ouverture', async () => {
    const opened = (await t.admin('GET', '/api/shop/settings')).body;
    const first = await t.admin('PUT', '/api/shop/settings', { ...opened, title: 'Première' });
    expect(first.status).toBe(200);
    await new Promise((r) => setTimeout(r, 5));
    const second = await t.admin('PUT', '/api/shop/settings', { ...first.body, title: 'Deuxième' });
    const stale = await t.admin('PUT', '/api/shop/settings', { ...first.body, title: 'Périmée' });
    expect(stale.status).toBe(409);
    expect(stale.body.details.updatedAt).toBe(second.body.updatedAt);
    expect((await t.admin('PUT', '/api/shop/settings', { ...second.body, title: opened.title })).status).toBe(200);
  });

  it('garde la trace d’un second paiement d’une commande payée, une seule fois', async () => {
    const { b, path, order: o } = await order(await product(), { payment: 'stripe' });
    const id = String((await b('GET', `${path}/payer`)).headers.location).split('/').at(-1)!;
    await notify(completed(id, { payment_intent: 'pi_1' }));
    await notify(completed(id, { payment_intent: 'pi_1' }));
    expect((await getOrder(o._id)).extraPayments).toBeUndefined();
    const again = completed(id, { payment_intent: 'pi_2', amount_total: 500 });
    expect((await t.admin('PUT', '/api/shop/settings', { ...(await t.admin('GET', '/api/shop/settings')).body, notifyEmail: 'vente@exemple.test' })).status).toBe(200);
    mails.length = 0;
    await Promise.all([notify(again), notify(again)]);
    await vi.waitFor(() => expect(mails).toHaveLength(1));
    expect(mails[0]).toMatchObject({ to: 'vente@exemple.test', subject: expect.stringContaining('Paiement en double') });
    expect(mails[0]!.text).toContain('pi_2');
    expect(mails[0]!.text).toContain(`/admin/boutique/commandes/${o._id}`);
    const paid = await getOrder(o._id);
    expect(paid.extraPayments).toEqual([{ at: expect.any(String), captureId: 'pi_2', amount: 500, currency: 'CAD' }]);
    expect(paid).toMatchObject({ status: 'paid', payment: { captureId: 'pi_1' } });
    expect(paid.history).toHaveLength(2);
  });

  it('signale un paiement en ligne reçu après un encaissement noté à la main', async () => {
    const { b, path, order: o } = await order(await product(), { payment: 'stripe' });
    const id = String((await b('GET', `${path}/payer`)).headers.location).split('/').at(-1)!;
    await t.admin('POST', `/api/orders/${o._id}/status`, { status: 'paid' });
    await notify(completed(id, { payment_intent: 'pi_3' }));
    expect((await getOrder(o._id)).extraPayments).toMatchObject([{ captureId: 'pi_3' }]);
  });

  it('encaisse une commande PayPal approuvée au retour du client', async () => {
    const { b, path, order: o } = await order(await product(), { payment: 'paypal' });
    const pay = await b('GET', `${path}/payer`);
    const id = String(pay.headers.location).split('=')[1]!;
    paypalOrders.get(id)!.status = 'APPROVED';
    await b('GET', `${path}?retour=1`);
    expect(await getOrder(o._id)).toMatchObject({ status: 'paid', payment: { captureId: 'CAP1' } });
  });

  it('refuse un avis PayPal que PayPal ne reconnaît pas', async () => {
    const { order: o } = await order(await product(), { payment: 'paypal' });
    const send = () => t.app.inject({ method: 'POST', url: '/boutique/webhook/paypal', payload: { event_type: 'PAYMENT.CAPTURE.COMPLETED', resource: { id: 'C', custom_id: o._id, amount: { value: '21.00', currency_code: 'CAD' } } }, headers: { 'paypal-transmission-sig': 'x' } });
    verified = 'FAILURE';
    expect((await send()).statusCode).toBe(400);
    expect((await getOrder(o._id)).status).toBe('pending');
    verified = 'SUCCESS';
    expect((await send()).statusCode).toBe(200);
    expect((await getOrder(o._id)).status).toBe('paid');
  });

  const notifySquare = (payment: object, key = 'cle-square') => {
    const body = JSON.stringify({ type: 'payment.updated', data: { object: { payment } } });
    const signature = createHmac('sha256', key).update(`https://site.test/boutique/webhook/square${body}`).digest('base64');
    return t.app.inject({ method: 'POST', url: '/boutique/webhook/square', payload: body, headers: { 'content-type': 'application/json', 'x-square-hmacsha256-signature': signature } });
  };
  const startSquare = async () => {
    const made = await order(await product(), { payment: 'square' });
    const url = String((await made.b('GET', `${made.path}/payer`)).headers.location);
    return { ...made, url, link: links.get(url.split('/').at(-1)!)! };
  };

  it('paie par Square : signature exigée et montant vérifié', async () => {
    const { b, path, url, link, order: o } = await startSquare();
    expect(url).toMatch(/^https:\/\/sandbox\.square\.link\//);
    // Le même lien resservira.
    expect((await b('GET', `${path}/payer`)).headers.location).toBe(url);
    expect((await notifySquare(squarePaid(link), 'autre')).statusCode).toBe(400);
    expect((await notifySquare(squarePaid(link, { amount_money: { amount: 1, currency: 'CAD' } }))).statusCode).toBe(200);
    expect((await getOrder(o._id)).status).toBe('pending');
    await notifySquare(squarePaid(link));
    expect((await getOrder(o._id)).status).toBe('paid');
    expect(link.deleted).toBeUndefined();
  });

  it('relit un paiement Square au retour du client', async () => {
    const { b, path, link, order: o } = await startSquare();
    await b('GET', `${path}?retour=1`);
    expect((await getOrder(o._id)).status).toBe('pending');
    link.paid = true;
    await b('GET', `${path}?retour=1`);
    expect(await getOrder(o._id)).toMatchObject({ status: 'paid', payment: { captureId: `PAY_${link.id}` } });
  });

  it('supprime le lien Square d’une commande annulée ou payée à la main', async () => {
    for (const status of ['cancelled', 'paid']) {
      const { link, order: o } = await startSquare();
      expect((await t.admin('POST', `/api/orders/${o._id}/status`, { status })).status).toBe(200);
      expect(link.deleted).toBe(true);
    }
  });

  it('annule une commande restée impayée et rend le stock, sauf si le paiement est arrivé', async () => {
    const lost = await product({}, 5);
    const first = await order(lost, { payment: 'stripe' });
    const second = await order(lost, { payment: 'stripe' });
    const paidAt = await second.b('GET', `${second.path}/payer`);
    const id = String(paidAt.headers.location).split('/').at(-1)!;
    // Payée chez Stripe, mais l'avis s'est perdu.
    Object.assign(sessions.get(id)!, { status: 'complete', payment_status: 'paid' });
    for (const o of [first.order, second.order]) await t.store.orders.updateOne({ _id: o._id }, { $set: { expiresAt: Date.now() - 1 } });
    await t.admin('GET', '/api/orders');
    expect((await getOrder(first.order._id)).status).toBe('cancelled');
    expect((await getOrder(second.order._id)).status).toBe('paid');
    expect(await stockOf(lost._id)).toBe(4);
  });
});

describe('adresses, factures et rapports', () => {
  it('donne une adresse libre à un produit du même nom et refuse une adresse prise', async () => {
    const make = async () => (await t.admin('POST', '/api/products', { name: 'Nouveau produit' })).body;
    const [a, b, c] = [await make(), await make(), await make()];
    expect([a.slug, b.slug, c.slug]).toEqual(['nouveau-produit', 'nouveau-produit-2', 'nouveau-produit-3']);
    const refused = await t.admin('PUT', `/api/products/${b._id}`, { ...b, slug: a.slug });
    expect(refused.status).toBe(409);
    expect(refused.body.error).toContain('autre produit');
    expect((await t.admin('PUT', `/api/products/${b._id}`, b)).status).toBe(200);
  });

  it('fige le coûtant, puis produit et joint la facture au paiement', async () => {
    await saveMedia(t.store, 'logo', 'logo.png', await sharp({ create: { width: 300, height: 120, channels: 3, background: '#336699' } }).png().toBuffer());
    await settings({ business: { name: 'Atelier Zoé', address: '1 rue des Pins', note: 'Merci!', logo: '/media/logo/logo.png' } });
    const p = await product({ cost: 800 });
    const { b, path, order: o } = await order(p);
    expect(o.lines[0].cost).toBe(800);
    expect((await b('GET', path)).body).not.toContain('facture.pdf');
    expect((await b('GET', `${path}/facture.pdf`)).statusCode).toBe(409);
    expect((await t.admin('GET', `/api/orders/${o._id}/invoice.pdf`)).status).toBe(409);

    mails.length = 0;
    expect((await t.admin('POST', `/api/orders/${o._id}/status`, { status: 'paid' })).status).toBe(200);
    await expect.poll(() => mails.flatMap((m) => m.attachments ?? []).map((a) => a.filename)).toContain(`facture-${o.number}.pdf`);
    expect((await b('GET', path)).body).toContain('facture.pdf');
    const pdf = await b('GET', `${path}/facture.pdf`);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    expect(pdf.rawPayload.subarray(0, 5).toString()).toBe('%PDF-');
    expect(pdf.rawPayload.toString('latin1')).toContain('/Subtype /Image');
    expect((await t.admin('GET', `/api/orders/${o._id}/invoice.pdf`)).status).toBe(200);
    expect((await t.anon('GET', `/api/orders/${o._id}/invoice.pdf`)).status).toBe(401);

    const report = (await t.admin('GET', '/api/shop/report')).body;
    expect(report.currencies[0].products.find((x: { quantity: number; cost: number }) => x.cost === 800)).toMatchObject({ sales: 2000, profit: 1200 });
    expect((await t.admin('GET', '/api/shop/report.csv')).body).toContain('Profit');
    expect((await t.admin('GET', '/api/shop/report.pdf')).body.startsWith('%PDF-')).toBe(true);
    expect((await t.admin('GET', '/api/shop/report?from=hier')).status).toBe(400);
    const { products } = (await t.admin('GET', '/api/shop/report/choices')).body;
    const filtered = (await t.admin('GET', `/api/shop/report.csv?product=${products[0].value}`)).body;
    expect(filtered).toContain(products[0].label);
    expect(filtered).not.toContain('Total encaissé');
    expect((await t.admin('GET', '/api/shop/report.pdf?inline=1&lang=en')).headers['content-disposition']).toMatch(/^inline/);
    expect((await t.anon('GET', '/api/shop/report')).status).toBe(401);
  });
});

describe('licence', () => {
  it('sans le Pro, ne prend aucune commande et garde l’accès à ce qui existe', async () => {
    const app = await startApp({}, true, undefined, undefined, { publicKey: testKeys.publicKey });
    try {
      expect((await app.admin('POST', '/api/products', { name: 'A' })).status).toBe(403);
      await app.admin('PUT', '/api/license', { key: licenseKey() });
      const p = (await app.admin('POST', '/api/products', { name: 'Gardé', price: 100, status: 'published' })).body;
      await app.admin('DELETE', '/api/license');
      expect((await app.anon('GET', `/boutique/produit/${p.slug}`)).body).toContain('ne prend pas de commandes');
      expect((await app.anon('POST', `/boutique/produit/${p.slug}`, {})).status).toBe(403);
      expect((await app.admin('GET', '/api/orders')).status).toBe(200);
      expect((await app.admin('GET', '/api/products')).body).toHaveLength(1);
    } finally {
      await app.stop();
    }
  });
});

describe('boutique : copies et import', () => {
  it('garde les fichiers des clients dans la migration et n’exporte ni commandes ni fichiers', async () => {
    const p = await product({ name: 'À copier', fileRequests: [{ id: 'logo', label: 'Logo' }] });
    const b = member();
    const data = new FormData();
    data.set('f_logo', new Blob([new Uint8Array(PNG)]), 'logo.png');
    await b('POST', `/boutique/produit/${p.slug}`, data);
    await checkout(b);
    const { fileId } = (await t.admin('GET', '/api/orders')).body[0].lines[0].files[0];

    const dir = await mkdtemp(join(tmpdir(), 'ologic-copie-'));
    const copy = await openFiles(dir);
    try {
      await migrate(t.store, copy);
      expect(await copy.shopFiles.find({ _id: fileId }).toArray()).toHaveLength(1);
      expect(await copy.orders.countDocuments()).toBeGreaterThan(0);
    } finally {
      await copy.close();
      await rm(dir, { recursive: true, force: true });
    }

    const exported = (await t.admin('GET', '/api/export?scope=site')).body;
    expect(exported.data.products.map((x: { _id: string }) => x._id)).toContain(p._id);
    expect(JSON.stringify(exported)).not.toContain(fileId);
    expect(exported.data.orders).toBeUndefined();
  });

  it('reconnaît les liens vers la boutique', async () => {
    const p = await product();
    const block = { id: 'b', type: 'announcement', props: { text: 'x', linkLabel: 'Voir', href: `/boutique/produit/${p.slug}` }, layout: { desktop: { col: 1, span: 12, row: 1, rowSpan: 1 } } };
    const page = (await t.admin('POST', '/api/pages', { title: 'Liens', slug: 'liens' })).body;
    const draft = { ...page.draft, layout: { sections: [{ id: 's', blocks: [block] }] } };
    expect((await t.admin('PUT', `/api/pages/${page._id}`, { version: page.version, slug: 'liens', draft })).status).toBe(200);
    expect((await t.admin('POST', `/api/pages/${page._id}/publish`, { version: page.version + 1 })).status).toBe(200);
    const report = (await t.admin('GET', '/api/check')).body;
    expect(JSON.stringify(report)).not.toContain('/boutique/produit/');
  });
});

describe('boutique : présentation et icône du panier', () => {
  const inMenuBar = async (slug: string) => {
    const menu = (await t.admin('POST', '/api/menus', { name: slug, items: [{ id: 'b', label: 'Boutique', href: '/boutique' }] })).body;
    const page = (await t.admin('POST', '/api/pages', { title: slug, slug })).body;
    const block = { id: 'm', type: 'menu', props: { menuId: menu._id, showCart: true }, layout: { desktop: { col: 1, span: 12, row: 1, rowSpan: 1 } } };
    const draft = { ...page.draft, layout: { sections: [{ id: 's', blocks: [block] }] } };
    expect((await t.admin('PUT', `/api/pages/${page._id}`, { version: page.version, slug, draft })).status).toBe(200);
    expect((await t.admin('POST', `/api/pages/${page._id}/publish`, { version: page.version + 1 })).status).toBe(200);
  };

  it('compte les articles du panier dans la barre de menu, sans mise en cache partagée', async () => {
    await inMenuBar('barre');
    const p = await product();
    const b = browser();
    const empty = await b('GET', '/barre');
    expect(empty.body).toContain('href="/boutique"');
    expect(empty.body).not.toContain('class="ol-cart-link"');
    await add(b, p, { qty: '2' });
    await add(b, p, { qty: '1' });
    const full = await b('GET', '/barre');
    expect(full.body).toContain('aria-label="Panier : 3 article(s)"');
    expect(full.headers['cache-control']).toBe('private, no-cache');
    expect((await browser()('GET', '/barre')).body).not.toContain('class="ol-cart-link"');
  });

  it('suit la présentation réglée et les choix permis aux visiteurs', async () => {
    for (let i = 0; i < 3; i++) await product({ category: 'Pagination' });
    const shown = async (query: string) => (await t.anon('GET', `/boutique?categorie=Pagination${query}`)).body as string;
    const count = (body: string) => body.split('class="ol-product-name"').length - 1;
    await settings({ layout: 'list', perPage: 2 });
    const first = await shown('');
    expect(first).toContain('class="ol-products ol-products-list"');
    expect(count(first)).toBe(2);
    expect(first).toContain('Page 1 de 2');
    expect(count(await shown('&page=2'))).toBe(1);
    const chosen = await shown('&vue=cartes&nombre=12');
    expect(chosen).not.toContain('class="ol-products ol-products-list"');
    expect(count(chosen)).toBe(3);
    await settings({ layout: 'list', perPage: 2, visitorChoice: false });
    const fixed = await shown('&vue=cartes&nombre=12');
    expect(fixed).toContain('class="ol-products ol-products-list"');
    expect(count(fixed)).toBe(2);
    expect(fixed).not.toContain('Par page');
    await settings();
  });

  it('affiche le titre et le message réglés', async () => {
    await product();
    const shown = async () => (await t.anon('GET', '/boutique')).body as string;
    await settings();
    expect(await shown()).toContain('<h1>Boutique</h1>');
    await settings({ title: 'Atelier', message: 'Fermé du 1er au 8.\n<b>Merci</b>' });
    const body = await shown();
    expect(body).toContain('<h1>Atelier</h1>');
    expect(body).toContain('Fermé du 1er au 8.\n&lt;b&gt;Merci&lt;/b&gt;');

    expect((await t.admin('PUT', '/api/settings', { bilingual: true, translations: { en: { siteName: 'Test site', description: '', variables: {} } } })).status).toBe(200);
    await settings({ title: 'Atelier', message: 'Fermé', translations: { en: { title: 'Workshop' } } });
    const en = (await t.anon('GET', '/en/boutique')).body as string;
    expect(en).toContain('<h1>Workshop</h1>');
    // Sans traduction, le message de la langue principale reste affiché.
    expect(en).toContain('>Fermé</p>');
    expect((await t.admin('PUT', '/api/settings', { bilingual: false })).status).toBe(200);
    await settings();
  });
});

describe('remise à la porte', () => {
  let door: Awaited<ReturnType<TestApp['addUser']>>;
  beforeAll(async () => {
    door = await t.addUser('remise');
  });
  const hand = (id: string, qty: number, collect = false) => door('POST', `/api/handout/${id}`, { line: 0, qty, collect });

  it('encaisse, remet en partie puis au complet, et refuse une remise de trop', async () => {
    const p = await product({ name: 'Billet', handout: true, shippable: false });
    const { b, path, order: o } = await order(p, {}, { qty: '3' });
    expect((await b('GET', path)).body).toContain('data:image/png;base64,');
    expect((await hand(o._id, 1)).status).toBe(409);
    const first = await hand(o._id, 1, true);
    expect(first.status, JSON.stringify(first.body)).toBe(200);
    expect(first.body).toMatchObject({ status: 'paid', lines: [{ qty: 3, delivered: 1 }], log: [{ qty: 1, by: 'remise' }] });
    expect(first.body.address).toBeUndefined();
    expect((await hand(o._id, 2)).body.lines[0].delivered).toBe(3);
    expect((await hand(o._id, 1)).status).toBe(409);
    expect((await hand(o._id, -1)).body.lines[0].delivered).toBe(2);
    expect((await getOrder(o._id)).handouts).toHaveLength(3);
    expect((await door('GET', '/api/handout')).body.map((x: { _id: string }) => x._id)).toContain(o._id);
  });

  it('ne laisse passer qu’une des deux portes qui remettent le même billet', async () => {
    const p = await product({ handout: true });
    const { order: o } = await order(p);
    await t.admin('POST', `/api/orders/${o._id}/status`, { status: 'paid' });
    const both = await Promise.all([hand(o._id, 1), hand(o._id, 1)]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
  });

  it('ne remet rien d’une commande annulée', async () => {
    const p = await product({ handout: true });
    const { b, path, order: o } = await order(p);
    await t.admin('POST', `/api/orders/${o._id}/status`, { status: 'cancelled' });
    expect((await hand(o._id, 1, true)).status).toBe(409);
    expect((await door('GET', `/api/handout/${o._id}`)).body.status).toBe('cancelled');
    expect((await door('GET', '/api/handout')).body.map((x: { _id: string }) => x._id)).not.toContain(o._id);
    expect((await b('GET', path)).body).not.toContain('data:image/png;base64,');
  });

  it('suit un produit coché après la vente', async () => {
    const p = await product();
    const { b, path, order: o } = await order(p);
    expect((await b('GET', path)).body).not.toContain('data:image/png;base64,');
    expect((await door('GET', `/api/handout/${o._id}`)).body.lines).toEqual([]);
    expect((await hand(o._id, 1, true)).status).toBe(404);
    const full = (await t.admin('GET', `/api/products/${p._id}`)).body;
    expect((await t.admin('PUT', `/api/products/${p._id}`, { ...full, handout: true })).status).toBe(200);
    expect((await door('GET', `/api/handout/${o._id}`)).body.lines).toHaveLength(1);
    expect((await b('GET', path)).body).toContain('data:image/png;base64,');
  });

  it('limite le bénévole à la remise, et la refuse au niveau lecture', async () => {
    for (const url of ['/api/orders', '/api/pages', '/api/products', '/api/settings']) expect((await door('GET', url)).status, url).toBe(403);
    const reader = await t.addUser('lecture');
    expect((await reader('GET', '/api/handout')).status).toBe(403);
    expect((await t.anon('GET', '/api/handout')).status).toBe(401);
    expect((await door('PUT', '/api/auth/language', { language: 'en' })).status).toBe(200);
  });
});

describe('avant de commander', () => {
  it('le panier montre pour chaque mode de livraison le total que la commande retiendra', async () => {
    await settings();
    const p = await product();
    const b = member();
    await add(b, p);
    const cart = (await b('GET', '/boutique/panier')).body;
    // 20,00 + 10,00 de poste + 5 % de TPS, puis le ramassage.
    expect(cart).toMatch(/ol-totals-0.*?Poste.*?10,00.*?31,50.*?ol-totals-1.*?Ramassage.*?Gratuite.*?21,00/s);
    await checkout(b, { shipping: 'ramasse' });
    expect((await t.admin('GET', '/api/orders')).body[0].totals.total).toBe(2100);
  });

  it('exige l’acceptation des conditions quand une page est indiquée', async () => {
    await settings({ termsUrl: '/conditions' });
    const b = member();
    await add(b, await product());
    expect((await b('GET', '/boutique/panier')).body).toContain('href="/conditions"');
    const refused = await checkout(b);
    expect(refused.statusCode).toBe(400);
    expect(refused.body).toContain('Acceptez les conditions');
    expect((await checkout(b, { terms: 'on' })).statusCode).toBe(303);
    expect((await t.admin('GET', '/api/orders')).body[0].termsAcceptedAt).toBeTruthy();
    await settings();
  });

  it('refuse une adresse de conditions qui n’est pas une page ou un lien web', async () => {
    expect((await t.admin('PUT', '/api/shop/settings', { termsUrl: 'javascript:alert(1)' })).status).toBe(400);
  });
});

describe('stock au panier', () => {
  it('regroupe les ajouts identiques et refuse de dépasser le stock', async () => {
    await settings();
    const p = await product({}, 3);
    const b = member();
    expect((await add(b, p, { qty: '2' })).statusCode).toBe(303);
    const over = await add(b, p, { qty: '2' });
    expect(over.statusCode).toBe(409);
    expect(over.body).toContain('Il n’en reste que 3 en stock.');
    expect((await add(b, p)).statusCode).toBe(303);
    const cart = (await b('GET', '/boutique/panier')).body;
    expect(cart.match(/name="line"/g)).toHaveLength(2); // une seule ligne : « Modifier » et « Retirer »
    const line = cart.match(/name="line" value="([^"]+)"/)![1]!;
    expect((await b('POST', '/boutique/panier', { line, qty: '4' })).statusCode).toBe(409);
    // Le stock a baissé depuis : réduire reste permis.
    await t.admin('PUT', '/api/shop/stock', { productId: p._id, quantity: 1 });
    expect((await b('POST', '/boutique/panier', { line, qty: '2' })).statusCode).toBe(303);
  });
});

describe('trouver les produits', () => {
  it('la recherche du site trouve un produit en vente, pas un brouillon', async () => {
    await product({ name: 'Chandelle à la cire', slug: 'chandelle' });
    await product({ name: 'Chandelle secrète', slug: 'secrete', status: 'draft' });
    const found = (await browser()('GET', '/recherche?q=chandelle')).body;
    expect(found).toContain('/boutique/produit/chandelle');
    expect(found).not.toContain('/boutique/produit/secrete');
  });

  it('le catalogue est au plan du site et la fiche a ses données structurées, sans balise injectée', async () => {
    await product({ name: 'Sac </script><b>', slug: 'sac', price: 1250 });
    expect((await browser()('GET', '/sitemap.xml')).body).toContain('<loc>https://site.test/boutique</loc>');
    const page = (await browser()('GET', '/boutique/produit/sac')).body;
    const json = page.match(/<script type="application\/ld\+json">(.*?)<\/script>/s)![1]!;
    expect(json).not.toContain('<');
    expect(JSON.parse(json)).toMatchObject({ '@type': 'Product', name: 'Sac </script><b>', offers: { price: '12.50', priceCurrency: 'CAD', availability: 'https://schema.org/InStock' } });
  });
});
