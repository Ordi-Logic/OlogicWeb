// Boutique dans l'administration : réglages, clés de paiement, stock, codes promo et commandes.
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { createT, dayIn, LANGS, newId, ORDER_STATUS, stockKey, zId, zPromo, zShopSettings, type HandoutOrder, type PaySettings, type Promo } from '@ologic/shared';
import { toCsv } from '../csv';
import type { Env } from '../env';
import { HttpError, notFound } from '../errors';
import { headerLang } from '../i18n';
import { readFile } from '../routes/media';
import type { PayDoc, Store } from '../store';
import { square } from './providers';
import { company } from './pdf';
import { reportChoices, reportCsvRows, reportPdf, salesReport } from './report';
import { getSettings } from '../render/context';
import { orderView, type Shop } from './service';

const zSecret = z.string().trim().max(300).regex(/^[\x21-\x7e]*$/, 'Clé invalide').default('');
const zStripe = z.object({ secretKey: zSecret, webhookSecret: zSecret });
const zPaypal = z.object({ clientId: zSecret, secret: zSecret, webhookId: zSecret, sandbox: z.boolean().default(true) });
const zSquare = z.object({ accessToken: zSecret, signatureKey: zSecret, locationId: zSecret, sandbox: z.boolean().default(true) });
const zStock = z.object({ productId: zId, variantId: z.union([z.literal(''), zId]).default(''), quantity: z.number().int('Quantité invalide').min(0, 'Quantité invalide').max(1_000_000, 'Quantité invalide') });
const zHand = z.object({ line: z.number().int().min(0), qty: z.number().int().min(-999).max(999).refine((n) => n !== 0, 'Quantité invalide'), collect: z.boolean().default(false) });
const zReportDay = z.union([z.literal(''), z.iso.date('Date invalide')]).default('');
const zReport = z.object({ from: zReportDay, to: zReportDay, group: z.enum(['day', 'month']).default('day'), product: z.string().max(100).default(''), category: z.string().max(80).default(''), payment: z.string().max(200).default('') });
// L'aperçu est un cadre du navigateur : sa langue vient de l'adresse, pas de ses en-têtes.
const zReportView = z.object({ lang: z.enum(LANGS).optional(), inline: z.literal('1').optional() });
const zStatus = z.object({ status: z.enum(Object.keys(ORDER_STATUS) as [keyof typeof ORDER_STATUS]), tracking: z.string().trim().max(200).optional() });

export function registerShopAdmin(app: FastifyInstance, store: Store, env: Env, shop: Shop) {
  const read = { config: { access: ['lecture', 'boutique'] as const } };
  const staff = { config: { access: 'boutique' as const } };
  const handout = { config: { access: 'remise' as const } };
  const pro = { config: { access: 'boutique' as const, feature: 'shop' as const } };

  /* ---------- Réglages ---------- */
  app.get('/api/shop/settings', read, () => shop.settings());
  app.put('/api/shop/settings', pro, async (req) => {
    const sent = zShopSettings.parse(req.body);
    const stale = (updatedAt: unknown) => new HttpError(409, 'Ce contenu a été modifié depuis son ouverture', { updatedAt });
    const stamp = (await store.shopSettings.findOne({ _id: 'shop' }))?.updatedAt;
    // Un client qui n'envoie pas `updatedAt` n'est pas contrôlé.
    if (sent.updatedAt && stamp && sent.updatedAt !== stamp) throw stale(stamp);
    const next = { ...sent, updatedAt: new Date().toISOString() };
    const guard = sent.updatedAt && stamp;
    const { matchedCount } = await store.shopSettings.replaceOne(guard ? { _id: 'shop', updatedAt: stamp } : { _id: 'shop' }, { _id: 'shop', ...next }, { upsert: !guard });
    if (guard && !matchedCount) throw stale((await store.shopSettings.findOne({ _id: 'shop' }))?.updatedAt);
    return next;
  });

  /* ---------- Fournisseurs de paiement ---------- */
  const paySettings = async (): Promise<PaySettings> => {
    const doc = await store.shopPay.findOne({ _id: 'pay' });
    return {
      stripe: { configured: Boolean(doc?.stripe), test: Boolean(doc?.stripe?.secretKey.includes('_test_')), webhook: Boolean(doc?.stripe?.webhookSecret) },
      paypal: { configured: Boolean(doc?.paypal), clientId: doc?.paypal?.clientId ?? '', sandbox: doc?.paypal?.sandbox ?? true, webhookId: doc?.paypal?.webhookId ?? '' },
      square: { configured: Boolean(doc?.square), sandbox: doc?.square?.sandbox ?? true, webhook: Boolean(doc?.square?.signatureKey), locationId: doc?.square?.locationId ?? '' },
      publicUrl: env.publicUrl,
    };
  };
  const savePay = (patch: Partial<PayDoc>) => store.shopPay.updateOne({ _id: 'pay' }, { $set: patch }, { upsert: true });
  app.get('/api/shop/pay', staff, paySettings);
  // Un secret laissé vide garde celui qui est enregistré.
  app.put('/api/shop/pay/stripe', pro, async (req) => {
    const next = zStripe.parse(req.body);
    const prev = (await store.shopPay.findOne({ _id: 'pay' }))?.stripe;
    const secretKey = next.secretKey || prev?.secretKey;
    if (!secretKey || !/^(sk|rk)_(test|live)_/.test(secretKey)) throw new HttpError(400, 'Indiquez la clé secrète Stripe (sk_… ou rk_…)');
    await savePay({ stripe: { secretKey, webhookSecret: next.webhookSecret || prev?.webhookSecret || '' } });
    return paySettings();
  });
  app.put('/api/shop/pay/paypal', pro, async (req) => {
    const next = zPaypal.parse(req.body);
    const prev = (await store.shopPay.findOne({ _id: 'pay' }))?.paypal;
    // Le secret enregistré ne sert pas à un autre identifiant.
    const secret = next.secret || (prev && prev.clientId === next.clientId ? prev.secret : '');
    if (!next.clientId || !secret) throw new HttpError(400, 'Indiquez l’identifiant et le secret PayPal');
    await savePay({ paypal: { ...next, secret } });
    return paySettings();
  });
  app.put('/api/shop/pay/square', pro, async (req) => {
    const next = zSquare.parse(req.body);
    const prev = (await store.shopPay.findOne({ _id: 'pay' }))?.square;
    const keys = { ...next, accessToken: next.accessToken || prev?.accessToken || '', signatureKey: next.signatureKey || prev?.signatureKey || '' };
    if (!keys.accessToken) throw new HttpError(400, 'Indiquez le jeton d’accès Square');
    // Square refuse toute autre devise que celle de l'emplacement : mieux vaut le dire ici qu'au client.
    const location = await square(keys, shop.request).location().catch((e: unknown) => {
      req.log.warn(e, 'Réglages Square refusés');
      throw new HttpError(400, 'Square a refusé ces réglages : vérifiez le jeton, l’emplacement et le bac à sable.');
    });
    if (location.currency !== (await shop.settings()).currency) throw new HttpError(400, 'La devise de l’emplacement Square doit être la même que celle de la boutique.');
    await savePay({ square: { ...keys, locationId: location.id } });
    return paySettings();
  });
  app.delete<{ Params: { provider: string } }>('/api/shop/pay/:provider', staff, async (req) => {
    const { provider } = req.params;
    if (provider !== 'stripe' && provider !== 'paypal' && provider !== 'square') throw notFound();
    // Absent et non `null` : le document est réécrit sans ce fournisseur.
    const doc = await store.shopPay.findOne({ _id: 'pay' });
    if (doc) {
      delete doc[provider];
      await store.shopPay.replaceOne({ _id: 'pay' }, doc, { upsert: true });
    }
    return paySettings();
  });

  /* ---------- Stock ---------- */
  app.get('/api/shop/stock', read, async () => Object.fromEntries((await store.shopStock.find().toArray()).map((s) => [s._id, s.quantity])));
  app.put('/api/shop/stock', pro, async (req) => {
    const { productId, variantId, quantity } = zStock.parse(req.body);
    const product = await store.products.findOne({ _id: productId });
    if (!product || (variantId ? !product.variants.some((v) => v.id === variantId) : product.variants.length > 0)) throw notFound('Produit');
    await store.shopStock.updateOne({ _id: stockKey(productId, variantId) }, { $set: { quantity } }, { upsert: true });
    return { quantity };
  });

  /* ---------- Codes promo ---------- */
  const promoBody = async (body: unknown, id: string, uses: number, createdAt: string) => {
    const promo = zPromo.parse({ ...(body as object), _id: id, uses, createdAt, updatedAt: new Date().toISOString() });
    const same = await store.promos.findOne({ code: promo.code });
    if (same && same._id !== id) throw new HttpError(409, 'Ce code promo existe déjà');
    return promo;
  };
  app.get('/api/promos', read, async () => store.promos.find().sort({ code: 1 }).toArray());
  app.post('/api/promos', pro, async (req) => {
    const promo = await promoBody(req.body, newId(), 0, new Date().toISOString());
    await store.promos.insertOne(promo);
    return promo;
  });
  app.put<{ Params: { id: string } }>('/api/promos/:id', pro, async (req) => {
    const prev = await store.promos.findOne({ _id: req.params.id });
    if (!prev) throw notFound('Code promo');
    // Le compteur d'utilisations n'est pas réécrit : des commandes peuvent arriver pendant l'enregistrement.
    const fields: Partial<Promo> = await promoBody(req.body, prev._id, prev.uses, prev.createdAt);
    delete fields._id;
    delete fields.uses;
    return store.promos.findOneAndUpdate({ _id: prev._id }, { $set: fields }, { returnDocument: 'after' });
  });
  app.delete<{ Params: { id: string } }>('/api/promos/:id', staff, async (req) => {
    if (!(await store.promos.deleteOne({ _id: req.params.id })).deletedCount) throw notFound('Code promo');
    return { ok: true };
  });

  /* ---------- Commandes : accessibles même sans le Pro ---------- */
  const find = async (id: string) => {
    const order = await store.orders.findOne({ _id: id });
    if (!order) throw notFound('Commande');
    return order;
  };
  app.get('/api/orders', staff, async () => {
    await shop.sweep();
    return (await store.orders.find().sort({ createdAt: -1 }).toArray()).map(orderView);
  });
  app.get<{ Params: { id: string } }>('/api/orders/:id', staff, async (req) => orderView(await find(req.params.id)));
  app.post<{ Params: { id: string } }>('/api/orders/:id/status', staff, async (req) => {
    const { status, tracking } = zStatus.parse(req.body);
    return orderView(await shop.setStatus(await find(req.params.id), status, req.user!.name, tracking));
  });
  app.delete<{ Params: { id: string } }>('/api/orders/:id', staff, async (req) => {
    await shop.remove(await find(req.params.id));
    return { ok: true };
  });
  app.get<{ Params: { id: string; file: string } }>('/api/orders/:id/files/:file', staff, async (req, reply) => {
    const order = await find(req.params.id);
    const file = order.lines.flatMap((l) => l.files).find((f) => f.fileId === req.params.file);
    if (!file) throw notFound('Fichier');
    // Toujours en téléchargement : le contenu vient d'un visiteur.
    return reply.type(file.type).header('content-disposition', `attachment; filename*=UTF-8''${encodeURIComponent(file.name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16)}`)}`).send(await readFile(store.shopFiles, file.fileId));
  });
  app.get<{ Params: { id: string } }>('/api/orders/:id/invoice.pdf', staff, async (req, reply) => {
    const { filename, content, contentType } = await shop.invoice(await find(req.params.id));
    return reply.type(contentType).header('content-disposition', `attachment; filename="${filename}"`).send(content);
  });

  /* ---------- Rapports : comme les commandes, accessibles même sans le Pro ---------- */
  // Sans dates : du premier du mois à aujourd'hui.
  const sales = () => Promise.all([store.orders.find().toArray(), store.products.find().toArray()]);
  const report = async (query: unknown) => {
    const { from, to, ...filters } = zReport.parse(query);
    const { timeZone } = await getSettings(store);
    const today = dayIn(timeZone);
    return salesReport(...(await sales()), { ...filters, from: from || `${today.slice(0, 7)}-01`, to: to || today, timeZone });
  };
  app.get('/api/shop/report/choices', staff, async () => reportChoices(...(await sales())));
  app.get('/api/shop/report', staff, (req) => report(req.query));
  app.get('/api/shop/report.csv', staff, async (req, reply) => {
    const t = createT(headerLang(req));
    const data = await report(req.query);
    return reply.type('text/csv; charset=utf-8').header('content-disposition', `attachment; filename="ventes-${data.from}-${data.to}.csv"`).send(toCsv(reportCsvRows(data, t), t));
  });
  app.get('/api/shop/report.pdf', staff, async (req, reply) => {
    const view = zReportView.parse(req.query);
    const lang = view.lang ?? headerLang(req);
    const data = await report(req.query);
    const from = await company(store, (await shop.settings()).business, lang);
    return reply.type('application/pdf').header('content-disposition', `${view.inline ? 'inline' : 'attachment'}; filename="ventes-${data.from}-${data.to}.pdf"`).send(await reportPdf(data, from, lang, createT(lang)));
  });

  /* ---------- Remise à la porte ---------- */
  app.get('/api/handout', handout, async () => {
    await shop.sweep();
    const tracked = await shop.tracker();
    const orders: HandoutOrder[] = [];
    for (const o of await store.orders.find().sort({ createdAt: -1 }).toArray()) {
      const lines = tracked(o);
      if (lines.length && o.status !== 'cancelled' && o.status !== 'refunded') orders.push(shop.handoutOrder(o, lines));
    }
    return orders;
  });
  // Cible du code QR : même annulée, la commande est montrée, pour ne rien remettre.
  app.get<{ Params: { id: string } }>('/api/handout/:id', handout, async (req) => {
    const order = await find(req.params.id);
    return shop.handoutOrder(order, (await shop.tracker())(order));
  });
  app.post<{ Params: { id: string } }>('/api/handout/:id', handout, async (req) => {
    const { line, qty, collect } = zHand.parse(req.body);
    return shop.hand(await find(req.params.id), line, qty, req.user!.name, collect);
  });

  app.get('/api/orders.csv', staff, async (req, reply) => {
    const t = createT(headerLang(req));
    const money = (cents: number) => (cents / 100).toFixed(2);
    const rows: unknown[][] = [[t('Numéro'), t('Date'), t('Statut'), t('Nom'), t('Courriel'), t('Téléphone'), t('Articles'), t('Personnalisation'), t('Livraison'), t('Adresse'), t('Sous-total'), t('Rabais'), t('Frais de livraison'), t('Taxes'), t('Total'), t('Devise'), t('Paiement'), t('Note')]];
    for (const o of await store.orders.find().sort({ createdAt: -1 }).toArray()) {
      rows.push([
        o.number, o.createdAt, t(ORDER_STATUS[o.status]), o.customer.name, o.customer.email, o.customer.phone ?? '',
        o.lines.map((l) => `${l.qty} × ${l.name}${l.variantName ? ` (${l.variantName})` : ''}`).join(', '),
        o.lines.flatMap((l) => l.answers.map((a) => `${a.label} : ${Array.isArray(a.value) ? a.value.join(', ') : a.value === true ? t('Oui') : a.value === false ? t('Non') : a.value}`)).join(' | '),
        o.shippingMethod?.label ?? '',
        o.address ? [o.address.line1, o.address.line2, o.address.city, o.address.region, o.address.postal, o.address.country].filter(Boolean).join(', ') : '',
        money(o.totals.subtotal), money(o.totals.discount), money(o.totals.shipping), money(o.totals.taxes.reduce((n, x) => n + x.amount, 0)), money(o.totals.total), o.currency, o.payment.label, o.note,
      ]);
    }
    return reply.type('text/csv; charset=utf-8').header('content-disposition', 'attachment; filename="commandes.csv"').send(toCsv(rows, t));
  });
}
