// Stripe Checkout, PayPal Orders v2 et les liens de paiement Square, appelés directement : la carte est saisie chez eux, jamais sur le site.
import { createHmac, timingSafeEqual } from 'node:crypto';

const TIMEOUT = 15_000;
const TOLERANCE = 300;

/** État d'un paiement chez le fournisseur. `open` : peut encore être payé à `url`. */
export interface Payment { state: 'paid' | 'processing' | 'open' | 'none'; amount?: number; currency?: string; captureId?: string; url?: string }
export interface Checkout { orderId: string; label: string; total: number; currency: string; email: string; expiresAt: number; returnUrl: string; cancelUrl: string }
export interface Started { reference: string; url: string }

export interface StripeKeys { secretKey: string; webhookSecret: string }
export interface PaypalKeys { clientId: string; secret: string; webhookId: string; sandbox: boolean }
export interface SquareKeys { accessToken: string; signatureKey: string; locationId: string; sandbox: boolean }

async function call(request: typeof fetch, url: string, init: RequestInit): Promise<Record<string, any>> { // eslint-disable-line @typescript-eslint/no-explicit-any
  const res = await request(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(TIMEOUT) });
  const body = (await res.json().catch(() => ({}))) as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  // Le détail va au journal : il peut nommer des réglages du compte.
  if (!res.ok) throw new Error(`${new URL(url).host} : HTTP ${res.status} ${body.error?.message ?? body.errors?.[0]?.detail ?? body.error_description ?? body.message ?? ''}`.trim());
  return body;
}

/* ---------- Stripe ---------- */
const STRIPE = 'https://api.stripe.com/v1/checkout/sessions';

/** Session Checkout telle que Stripe la renvoie, par l'API ou par un avis. */
export function stripePayment(session: Record<string, unknown>): Payment {
  const paid = session.payment_status === 'paid';
  const state = paid ? 'paid' : session.status === 'complete' ? 'processing' : session.status === 'open' ? 'open' : 'none';
  return {
    state,
    amount: typeof session.amount_total === 'number' ? session.amount_total : undefined,
    currency: typeof session.currency === 'string' ? session.currency.toUpperCase() : undefined,
    captureId: typeof session.payment_intent === 'string' ? session.payment_intent : undefined,
    url: typeof session.url === 'string' ? session.url : undefined,
  };
}

export function stripe(keys: StripeKeys, request: typeof fetch) {
  const headers = { authorization: `Bearer ${keys.secretKey}` };
  return {
    async start(o: Checkout): Promise<Started> {
      const body = new URLSearchParams({
        mode: 'payment',
        'line_items[0][price_data][currency]': o.currency.toLowerCase(),
        'line_items[0][price_data][product_data][name]': o.label,
        'line_items[0][price_data][unit_amount]': String(o.total),
        'line_items[0][quantity]': '1',
        client_reference_id: o.orderId,
        customer_email: o.email,
        expires_at: String(Math.floor(o.expiresAt / 1000)),
        success_url: o.returnUrl,
        cancel_url: o.cancelUrl,
      });
      const session = await call(request, STRIPE, { method: 'POST', headers, body });
      return { reference: String(session.id), url: String(session.url) };
    },
    check: async (reference: string): Promise<Payment> => stripePayment(await call(request, `${STRIPE}/${encodeURIComponent(reference)}`, { headers })),
  };
}

/** Signature `Stripe-Signature` : HMAC-SHA256 de « horodatage.corps » avec le secret du point de terminaison. */
export function verifyStripeSignature(secret: string, header: unknown, raw: Buffer, now = Date.now()): boolean {
  if (!secret || typeof header !== 'string') return false;
  const parts = header.split(',').map((p) => p.split('=') as [string, string]);
  const time = parts.find(([k]) => k === 't')?.[1];
  if (!time || Math.abs(now / 1000 - Number(time)) > TOLERANCE) return false;
  const expected = createHmac('sha256', secret).update(`${time}.`).update(raw).digest();
  return parts.some(([k, v]) => k === 'v1' && /^[0-9a-f]{64}$/.test(v ?? '') && timingSafeEqual(expected, Buffer.from(v, 'hex')));
}

/* ---------- PayPal ---------- */
const amountOf = (cents: number) => (cents / 100).toFixed(2);
export const centsOf = (value: unknown) => Math.round(Number(value) * 100);

export function paypal(keys: PaypalKeys, request: typeof fetch) {
  const base = keys.sandbox ? 'https://api-m.sandbox.paypal.com' : 'https://api-m.paypal.com';

  async function api(path: string, body?: unknown, extra: Record<string, string> = {}) {
    const auth = await call(request, `${base}/v1/oauth2/token`, {
      method: 'POST',
      headers: { authorization: `Basic ${Buffer.from(`${keys.clientId}:${keys.secret}`).toString('base64')}`, 'content-type': 'application/x-www-form-urlencoded' },
      body: 'grant_type=client_credentials',
    });
    return call(request, `${base}${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { authorization: `Bearer ${auth.access_token}`, 'content-type': 'application/json', ...extra },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  }

  function payment(order: Record<string, any>): Payment { // eslint-disable-line @typescript-eslint/no-explicit-any
    const capture = order.purchase_units?.[0]?.payments?.captures?.[0];
    if (!capture) return { state: order.status === 'CREATED' || order.status === 'PAYER_ACTION_REQUIRED' || order.status === 'APPROVED' ? 'open' : 'none' };
    const state = capture.status === 'COMPLETED' ? 'paid' : capture.status === 'PENDING' ? 'processing' : 'none';
    return { state, amount: centsOf(capture.amount?.value), currency: capture.amount?.currency_code, captureId: capture.id };
  }

  return {
    async start(o: Checkout): Promise<Started> {
      const order = await api('/v2/checkout/orders', {
        intent: 'CAPTURE',
        purchase_units: [{ custom_id: o.orderId, description: o.label, amount: { currency_code: o.currency, value: amountOf(o.total) } }],
        payment_source: { paypal: { experience_context: { return_url: o.returnUrl, cancel_url: o.cancelUrl, user_action: 'PAY_NOW', shipping_preference: 'NO_SHIPPING' } } },
      }, { 'paypal-request-id': `${o.orderId}-${Date.now()}` });
      const url = (order.links as { rel: string; href: string }[] | undefined)?.find((l) => l.rel === 'payer-action' || l.rel === 'approve')?.href;
      if (!url) throw new Error('PayPal : aucune adresse de paiement reçue');
      return { reference: String(order.id), url };
    },
    /** `capture` : encaisse une commande que l'acheteur a approuvée. */
    async check(reference: string, capture: boolean): Promise<Payment> {
      const path = `/v2/checkout/orders/${encodeURIComponent(reference)}`;
      let order = await api(path);
      if (capture && order.status === 'APPROVED')
        order = await api(`${path}/capture`, {}, { 'paypal-request-id': `capture-${reference}`, prefer: 'return=representation' });
      return payment(order);
    },
    async verify(headers: Record<string, unknown>, event: unknown): Promise<boolean> {
      if (!keys.webhookId || !headers['paypal-transmission-sig']) return false;
      const h = (name: string) => String(headers[`paypal-${name}`] ?? '');
      const result = await api('/v1/notifications/verify-webhook-signature', {
        auth_algo: h('auth-algo'), cert_url: h('cert-url'), transmission_id: h('transmission-id'), transmission_sig: h('transmission-sig'),
        transmission_time: h('transmission-time'), webhook_id: keys.webhookId, webhook_event: event,
      });
      return result.verification_status === 'SUCCESS';
    },
  };
}

/* ---------- Square ---------- */
const SQUARE_VERSION = '2026-12-16';

/** Paiement tel que Square le renvoie, par l'API ou par un avis. */
export function squarePayment(payment: Record<string, any>): Payment { // eslint-disable-line @typescript-eslint/no-explicit-any
  const state = payment.status === 'COMPLETED' ? 'paid' : payment.status === 'APPROVED' || payment.status === 'PENDING' ? 'processing' : 'none';
  // `amount_money` exclut le pourboire, contrairement à `total_money`.
  const amount = payment.amount_money?.amount;
  return { state, amount: typeof amount === 'number' ? amount : undefined, currency: payment.amount_money?.currency, captureId: String(payment.id) };
}

export function square(keys: SquareKeys, request: typeof fetch) {
  const base = keys.sandbox ? 'https://connect.squareupsandbox.com' : 'https://connect.squareup.com';
  const api = (path: string, method = 'GET', body?: unknown) =>
    call(request, `${base}/v2/${path}`, {
      method,
      headers: { authorization: `Bearer ${keys.accessToken}`, 'square-version': SQUARE_VERSION, 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  /** La référence d'une commande réunit le lien de paiement et la commande Square. */
  const parts = (reference: string) => reference.split(':').map(encodeURIComponent) as [string, string];

  return {
    /** Emplacement réglé, ou l'emplacement principal du compte. */
    async location(): Promise<{ id: string; currency: string }> {
      const { location } = await api(`locations/${encodeURIComponent(keys.locationId || 'main')}`);
      return { id: String(location.id), currency: String(location.currency) };
    },
    async start(o: Checkout): Promise<Started> {
      const { payment_link: link } = await api('online-checkout/payment-links', 'POST', {
        idempotency_key: `${o.orderId}-${Date.now()}`,
        quick_pay: { name: o.label, price_money: { amount: o.total, currency: o.currency }, location_id: keys.locationId },
        checkout_options: { redirect_url: o.returnUrl },
        pre_populated_data: { buyer_email: o.email },
        payment_note: o.orderId,
      });
      return { reference: `${link.id}:${link.order_id}`, url: String(link.url) };
    },
    async check(reference: string): Promise<Payment> {
      const [linkId, orderId] = parts(reference);
      const { order } = await api(`orders/${orderId}`);
      let found: Payment | undefined;
      for (const tender of (order.tenders ?? []) as { id: string; payment_id?: string }[]) {
        const payment = squarePayment((await api(`payments/${encodeURIComponent(tender.payment_id ?? tender.id)}`)).payment);
        if (payment.state === 'paid') return payment;
        if (payment.state === 'processing') found = payment;
      }
      if (found) return found;
      if (order.state === 'CANCELED') return { state: 'none' };
      const { payment_link: link } = await api(`online-checkout/payment-links/${linkId}`);
      return { state: 'open', url: String(link.url) };
    },
    /** Un lien Square n'expire pas : sa suppression annule aussi la commande chez Square. */
    async cancel(reference: string): Promise<void> {
      await api(`online-checkout/payment-links/${parts(reference)[0]}`, 'DELETE');
    },
  };
}

/** `x-square-hmacsha256-signature` : HMAC-SHA256 en base64 de l'adresse du webhook suivie du corps. */
export function verifySquareSignature(key: string, url: string, header: unknown, raw: Buffer): boolean {
  if (!key || typeof header !== 'string') return false;
  const expected = Buffer.from(createHmac('sha256', key).update(url).update(raw).digest('base64'));
  const given = Buffer.from(header);
  return given.length === expected.length && timingSafeEqual(expected, given);
}
