// Boutique : panier, commande, stock, paiements et courriels.
import { isDeepStrictEqual } from 'node:util';
import { createHash, randomBytes } from 'node:crypto';
import type { FastifyBaseLogger } from 'fastify';
import { type PricedLine,
  createT, dayIn, formatMoney, localProduct, localShopSettings, MAX_PRICE, newId, ORDER_NEXT, prefixed, priceOrder, promoBase, promoProblem, secondLang, stockKey, zShopSettings,
  type Address, type FieldValues, type HandoutOrder, type Lang, type Msg, type Order, type OrderLine, type OrderStatus, type PayMethod, type Product, type ProductVariant,
  type Promo, type ShopSettings, type T,
} from '@ologic/shared';
import type { Env } from '../env';
import { createLock, HttpError } from '../errors';
import type { License } from '../license';
import { memberMail, type Mailer } from '../mail';
import { getSettings } from '../render/context';
import { sniffImage } from '../routes/media';
import type { CartDoc, CartFile, CartLine, OrderDoc, Store } from '../store';
import { invoiceName, invoicePdf, paidAt } from './invoice';
import { company } from './pdf';
import { paypal, square, stripe, type Payment } from './providers';

export const CART_DAYS = 7;
const DAY = 86_400_000;
const MINUTE = 60_000;
/** Temps laissé pour payer en ligne avant que le stock soit rendu. */
export const PAY_WINDOW = 60 * MINUTE;
export const SWEEP_INTERVAL = 5 * MINUTE;
export const MAX_LINES = 30;
export const MAX_QTY = 999;
export const MAX_FILE = 15 * 1024 * 1024;
const MAX_CART_FILES = 20;
/** Fichiers de tous les paniers en cours : au-delà, le formulaire public ne peut plus remplir le disque. */
const MAX_PENDING_BYTES = 1024 * 1024 * 1024;

/** Montant d'un don : au moins le minimum du produit, au plus le plus grand prix permis. */
export const validDonation = (product: Product, amount: number | undefined): amount is number =>
  amount !== undefined && Number.isInteger(amount) && amount >= product.donation.min && amount <= MAX_PRICE;

const digest = (token: string) => createHash('sha256').update(token).digest('hex');
const newToken = () => randomBytes(32).toString('base64url');

export const orderView = (doc: OrderDoc): Order => {
  const order: Partial<OrderDoc> = { ...doc };
  delete order.tokens;
  delete order.reserved;
  delete order.lang;
  delete order.expiresAt;
  delete order.handoutRev;
  return order as Order;
};

export interface Upload { requestId: string; name: string; content: Buffer }
/** `left` : quantité que cette ligne peut atteindre d'après le stock; `null` si le stock n'est pas suivi. */
export interface CartItem { line: CartLine; product: Product | null; variant: ProductVariant | null; unitPrice: number; left: number | null }
export interface CartView { items: CartItem[]; settings: ShopSettings; subtotal: number; discount: number; promo: Promo | null; promoProblem: Msg | null; needsShipping: boolean; priced: PricedLine[] }
export interface CheckoutInput { name: string; email: string; phone: string; note: string; shipping: string; address: Address | null; payment: string; userId?: string; acceptedTerms?: boolean }
export interface Method { value: string; label: string }

/** Images et PDF seulement, d'après leur contenu. */
function sniffUpload(content: Buffer): { type: string; ext: string } | null {
  return sniffImage(content) ?? (content.toString('latin1', 0, 5) === '%PDF-' ? { type: 'application/pdf', ext: 'pdf' } : null);
}

export function createShop(store: Store, env: Env, mailer: Mailer, log: FastifyBaseLogger, license: Pick<License, 'has'>, request: typeof fetch = fetch) {
  const settings = async (): Promise<ShopSettings> => zShopSettings.parse((await store.shopSettings.findOne({ _id: 'shop' })) ?? {});
  const pay = () => store.shopPay.findOne({ _id: 'pay' });

  /* ---------- Paniers ---------- */
  const cartOf = async (token: string | undefined): Promise<CartDoc | null> => {
    const cart = token ? await store.carts.findOne({ _id: digest(token) }) : null;
    return cart && cart.expiresAt > Date.now() ? cart : null;
  };
  const saveCart = (cart: CartDoc) => store.carts.replaceOne({ _id: cart._id }, { ...cart, expiresAt: Date.now() + CART_DAYS * DAY }, { upsert: true });
  const removeFiles = async (files: CartFile[]) => {
    for (const f of files) await store.shopFiles.delete(f.fileId).catch((e: unknown) => log.warn(e, 'Fichier de panier non supprimé'));
  };
  const lock = createLock();

  /** Stock restant d'un produit ou d'une variante; `null` s'il n'est pas suivi. */
  async function available(product: Product, variantId: string): Promise<number | null> {
    const tracked = product.variants.length ? product.variants.find((v) => v.id === variantId)?.trackStock : product.trackStock;
    if (!tracked) return null;
    return (await store.shopStock.findOne({ _id: stockKey(product._id, variantId) }))?.quantity ?? 0;
  }
  const inCart = (cart: CartDoc, productId: string, variantId: string, except?: CartLine) =>
    cart.lines.reduce((n, l) => n + (l !== except && l.productId === productId && l.variantId === variantId ? l.qty : 0), 0);
  /** Le stock est vérifié dès le panier; la commande le réserve pour de bon. */
  async function checkStock(product: Product, variantId: string, wanted: number) {
    const left = await available(product, variantId);
    if (left !== null && wanted > left) throw new HttpError(409, 'Il n’en reste que {n} en stock.', undefined, { n: left });
  }

  /** Ajoute une ligne au panier, créé au besoin. Rend le jeton du témoin. */
  function add(token: string | undefined, line: { product: Product; variantId: string; qty: number; answers: FieldValues; amount?: number }, uploads: Upload[]) {
    return lock(async () => {
      const donation = line.product.kind === 'don';
      if (donation && !validDonation(line.product, line.amount)) throw new HttpError(400, 'Montant invalide');
      const found = await cartOf(token);
      const next = found ? token! : newToken();
      const cart = found ?? { _id: digest(next), lines: [], promo: '', expiresAt: 0 };
      // Le même article, avec les mêmes réponses et sans fichier, grossit sa ligne.
      const same = donation || uploads.length ? undefined : cart.lines.find((l) => l.productId === line.product._id && l.variantId === line.variantId && !l.files.length
        && isDeepStrictEqual(l.answers, line.answers) && l.qty + line.qty <= MAX_QTY);
      if (!donation) await checkStock(line.product, line.variantId, inCart(cart, line.product._id, line.variantId) + line.qty);
      if (same) {
        same.qty += line.qty;
        await saveCart(cart);
        return next;
      }
      if (cart.lines.length >= MAX_LINES) throw new HttpError(409, 'Le panier est plein.');
      if (cart.lines.flatMap((l) => l.files).length + uploads.length > MAX_CART_FILES) throw new HttpError(409, 'Trop de fichiers dans le panier.');
      const kinds = uploads.map((u) => {
        const kind = sniffUpload(u.content);
        if (!kind) throw new HttpError(400, '« {filename} » doit être une image (JPEG, PNG, GIF, WebP, AVIF) ou un PDF.', undefined, { filename: u.name });
        return kind;
      });
      if (uploads.length) {
        const size = uploads.reduce((n, u) => n + u.content.length, 0);
        const pending = (await store.carts.find().toArray()).flatMap((c) => c.lines.flatMap((l) => l.files)).reduce((n, f) => n + f.size, 0);
        if (pending + size > MAX_PENDING_BYTES) throw new HttpError(429, 'La boutique ne peut pas recevoir de fichier pour le moment. Réessayez plus tard.');
      }
      const files: CartFile[] = [];
      for (const [i, u] of uploads.entries()) {
        const fileId = newId();
        const name = `${u.name.replace(/\.[^.]*$/, '').normalize('NFC').replace(/[^\p{L}\p{N} _-]+/gu, '-').slice(0, 120) || 'fichier'}.${kinds[i]!.ext}`;
        await new Promise<void>((resolve, reject) => {
          const up = store.shopFiles.openUploadStreamWithId(fileId, name, { metadata: { contentType: kinds[i]!.type } });
          up.on('finish', () => resolve()).on('error', reject);
          up.end(u.content);
        });
        files.push({ requestId: u.requestId, fileId, name, type: kinds[i]!.type, size: u.content.length });
      }
      cart.lines.push({ id: newId(), productId: line.product._id, variantId: line.variantId, qty: donation ? 1 : line.qty, answers: line.answers, files, ...(donation && { amount: line.amount }) });
      await saveCart(cart);
      return next;
    });
  }

  /** Quantité d'une ligne; 0 la retire avec ses fichiers. */
  function setQty(token: string | undefined, lineId: string, qty: number) {
    return lock(async () => {
      const cart = await cartOf(token);
      const line = cart?.lines.find((l) => l.id === lineId);
      if (!cart || !line) return;
      if (qty > 0) {
        const wanted = line.amount === undefined ? Math.min(qty, MAX_QTY) : 1;
        // Réduire reste toujours permis, même si le stock a baissé depuis.
        const product = wanted > line.qty ? await store.products.findOne({ _id: line.productId }) : null;
        if (product) await checkStock(product, line.variantId, inCart(cart, line.productId, line.variantId, line) + wanted);
        line.qty = wanted;
      } else {
        cart.lines = cart.lines.filter((l) => l !== line);
        await removeFiles(line.files);
      }
      await saveCart(cart);
    });
  }

  function setPromo(token: string | undefined, code: string) {
    return lock(async () => {
      const cart = await cartOf(token);
      if (cart) await saveCart({ ...cart, promo: code.trim().toUpperCase().slice(0, 40) });
    });
  }

  /** Le panier aux prix du moment. Une ligne sans `product` n'est plus vendue. */
  async function view(cart: CartDoc | null, lang: Lang): Promise<CartView> {
    const [shop, site] = await Promise.all([settings(), getSettings(store)]);
    const second = lang === secondLang(site) ? lang : null;
    const items: CartItem[] = [];
    for (const line of cart?.lines ?? []) {
      const found = await store.products.findOne({ _id: line.productId, status: 'published' });
      const product = found && localProduct(found, second);
      const variant = product?.variants.find((v) => v.id === line.variantId) ?? null;
      const donation = product?.kind === 'don';
      // Un produit devenu un don (ou dont le minimum a monté) n'a plus de montant valable dans ce panier.
      const sold = product && (donation ? !line.variantId && validDonation(product, line.amount) : product.variants.length ? variant : !line.variantId);
      const stock = sold && !donation ? await available(product, line.variantId) : null;
      items.push({ line, product: sold ? product : null, variant, unitPrice: !sold ? 0 : donation ? line.amount! : (variant?.price ?? product.price), left: stock === null ? null : Math.max(0, stock - inCart(cart!, line.productId, line.variantId, line)) });
    }
    const priced = items.flatMap((i) => (i.product ? [{ unitPrice: i.unitPrice, qty: i.line.qty, taxable: i.product.taxable, shippable: i.product.shippable, donation: i.product.kind === 'don' }] : []));
    const subtotal = priceOrder(priced).subtotal;
    const promo = cart?.promo ? await store.promos.findOne({ code: cart.promo }) : null;
    const problem = !cart?.promo ? null : promo ? promoProblem(promo, promoBase(priced), dayIn(site.timeZone)) : ('Ce code promo n’est pas valide.' as const);
    return {
      items,
      settings: localShopSettings(shop, second),
      subtotal,
      discount: priceOrder(priced, { promo: problem ? null : promo }).discount,
      promo,
      promoProblem: problem,
      needsShipping: priced.some((l) => l.shippable),
      priced,
    };
  }

  /** Modes de paiement offerts : les fournisseurs en ligne demandent PUBLIC_URL pour le retour du client. */
  async function methods(shop: ShopSettings): Promise<Method[]> {
    const keys = env.publicUrl ? await pay() : null;
    return [
      ...(keys?.stripe ? [{ value: 'stripe', label: 'Carte de crédit (Stripe)' }] : []),
      ...(keys?.paypal ? [{ value: 'paypal', label: 'PayPal' }] : []),
      ...(keys?.square ? [{ value: 'square', label: 'Carte de crédit (Square)' }] : []),
      ...shop.offlineMethods.map((m) => ({ value: `offline:${m.id}`, label: m.label })),
    ];
  }

  /* ---------- Stock et codes promo ---------- */
  type Reserved = NonNullable<OrderDoc['reserved']>;

  async function stockNeeds(lines: Pick<OrderLine, 'productId' | 'variantId' | 'qty'>[]) {
    const needs = new Map<string, { qty: number; name: string }>();
    for (const l of lines) {
      const product = await store.products.findOne({ _id: l.productId });
      const variant = product?.variants.find((v) => v.id === l.variantId);
      if (!(variant ?? product)?.trackStock) continue;
      const key = stockKey(l.productId, l.variantId);
      needs.set(key, { qty: (needs.get(key)?.qty ?? 0) + l.qty, name: [product!.name, variant?.name].filter(Boolean).join(' – ') });
    }
    return needs;
  }

  async function release(reserved: Reserved | null) {
    if (!reserved) return;
    for (const { key, qty } of reserved.stock) await store.shopStock.updateOne({ _id: key }, { $inc: { quantity: qty } });
    if (reserved.promo) await store.promos.updateOne({ _id: reserved.promo }, { $inc: { uses: -1 } });
  }

  /** Retire du stock et compte l'utilisation du code, ou rien du tout. */
  async function reserve(lines: Pick<OrderLine, 'productId' | 'variantId' | 'qty'>[], promo: Promo | null): Promise<Reserved> {
    const done: Reserved = { stock: [] };
    try {
      for (const [key, { qty, name }] of await stockNeeds(lines)) {
        // La condition et le retrait ne font qu'une opération : le dernier article ne part qu'une fois.
        if (!(await store.shopStock.findOneAndUpdate({ _id: key, quantity: { $gte: qty } }, { $inc: { quantity: -qty } }, { returnDocument: 'after' })))
          throw new HttpError(409, 'Stock insuffisant pour « {name} ».', undefined, { name });
        done.stock.push({ key, qty });
      }
      if (promo) {
        const filter = { _id: promo._id, ...(promo.maxUses ? { uses: { $lt: promo.maxUses } } : {}) };
        if (!(await store.promos.findOneAndUpdate(filter, { $inc: { uses: 1 } }, { returnDocument: 'after' })))
          throw new HttpError(409, 'Ce code promo a atteint son nombre d’utilisations.');
        done.promo = promo._id;
      }
      return done;
    } catch (e) {
      await release(done);
      throw e;
    }
  }

  /* ---------- Factures ---------- */
  async function invoice(order: OrderDoc) {
    if (!paidAt(order)) throw new HttpError(409, 'Cette commande n’est pas payée : elle n’a pas de facture.');
    const [shop, site] = await Promise.all([settings(), getSettings(store)]);
    const content = await invoicePdf(order, await company(store, shop.business, order.lang), order.lang, site.timeZone);
    return { filename: invoiceName(order, order.lang), content, contentType: 'application/pdf' };
  }

  /* ---------- Courriels ---------- */
  /** Adresse de suivi, avec un nouveau jeton : seules les empreintes sont gardées. */
  async function link(order: OrderDoc) {
    const site = await getSettings(store);
    const token = newToken();
    const latest = (await store.orders.findOne({ _id: order._id })) ?? order;
    await store.orders.updateOne({ _id: order._id }, { $set: { tokens: [...latest.tokens, digest(token)].slice(-20) } });
    return env.publicUrl + prefixed(order.lang === secondLang(site) ? `/${order.lang}` : '', `/boutique/commande/${token}`);
  }

  const summary = (t: T, o: Order, lang: Lang) => {
    const money = (cents: number) => formatMoney(cents, o.currency, lang);
    return [
      ...o.lines.map((l) => `${l.qty} × ${l.name}${l.variantName ? ` (${l.variantName})` : ''} — ${money(l.unitPrice * l.qty)}`),
      '',
      `${t('Sous-total')} : ${money(o.totals.subtotal)}`,
      o.totals.discount > 0 && `${t('Rabais')} : -${money(o.totals.discount)}`,
      o.shippingMethod && `${o.shippingMethod.label} : ${money(o.totals.shipping)}`,
      ...o.totals.taxes.map((x) => `${x.name}${x.number ? ` (${x.number})` : ''} : ${money(x.amount)}`),
      `${t('Total')} : ${money(o.totals.total)}`,
    ].filter((v) => v !== false && v !== null).join('\n');
  };

  type Event = 'created' | 'paid' | 'ready' | 'shipped' | 'cancelled' | 'refunded';
  async function deliver(order: OrderDoc, event: Event) {
    if (!mailer.send) return;
    const [site, shop] = await Promise.all([getSettings(store), settings()]);
    const t = createT(order.lang);
    const second = order.lang === secondLang(site) ? order.lang : null;
    const siteName = (second && site.translations[second]?.siteName) || site.siteName;
    const n = order.number;
    const [subject, intro] = {
      created: [t('Commande n° {n} reçue', { n }), t('Merci, nous avons bien reçu votre commande.')],
      paid: [t('Commande n° {n} payée', { n }), t('Le paiement de votre commande est confirmé.')],
      ready: [t('Commande n° {n} prête', { n }), t('Votre commande est prête.')],
      shipped: [t('Commande n° {n} expédiée', { n }), t('Votre commande a été expédiée.')],
      cancelled: [t('Commande n° {n} annulée', { n }), t('Votre commande a été annulée.')],
      refunded: [t('Commande n° {n} remboursée', { n }), t('Votre commande a été remboursée.')],
    }[event];
    const offline = event === 'created' && order.status === 'pending' && order.payment.method === 'offline'
      ? localShopSettings(shop, second).offlineMethods.find((m) => order.payment.reference === m.id)?.instructions
      : '';
    const url = env.publicUrl ? await link(order) : '';
    const text = [
      intro,
      event === 'shipped' && order.tracking && t('Numéro de suivi : {tracking}', { tracking: order.tracking }),
      offline,
      summary(t, order, order.lang),
      url && t('Suivre la commande : {url}', { url }),
      url && event !== 'cancelled' && event !== 'refunded' && (await tracker())(order).length > 0 && t('À l’entrée, présentez le code QR affiché sur la page de suivi.'),
    ].filter(Boolean).join('\n\n');
    // La facture accompagne la confirmation du paiement. Sans elle, le courriel part quand même.
    const attached = order.status === 'paid' && (event === 'paid' || event === 'created')
      ? await invoice(order).catch((e: unknown) => void log.warn(e, 'Facture non jointe'))
      : undefined;
    await mailer.send({ ...memberMail(siteName, order.customer.email, subject!, `${text}\n`), ...(attached && { attachments: [attached] }) });
  }

  /** Courriel à l'adresse de notification de la boutique, dans la langue du site, avec le lien vers la commande. */
  async function tellSeller(order: OrderDoc, write: (t: T, lang: Lang) => [subject: string, text: string]) {
    const [site, shop] = await Promise.all([getSettings(store), settings()]);
    if (!mailer.send || !shop.notifyEmail) return;
    const lang: Lang = site.language.startsWith('en') ? 'en' : 'fr';
    const [subject, text] = write(createT(lang), lang);
    const url = env.publicUrl ? `\n\n${env.publicUrl}/admin/boutique/commandes/${order._id}` : '';
    await mailer.send(memberMail(site.siteName, shop.notifyEmail, subject, `${text}${url}\n`));
  }

  const notifySeller = (order: OrderDoc) =>
    tellSeller(order, (t, lang) => [
      t('Nouvelle commande n° {n}', { n: order.number }),
      `${order.customer.name} <${order.customer.email}>\n${t(order.status === 'paid' ? 'Payée' : 'En attente de paiement')} · ${order.payment.label}\n\n${summary(t, order, lang)}`,
    ]);

  const alertSeller = (order: OrderDoc, captureId: string, amount: number, currency: string) =>
    tellSeller(order, (t, lang) => [
      t('Paiement en double : commande n° {n}', { n: order.number }),
      `${order.customer.name} <${order.customer.email}>\n${order.payment.label}\n\n${t('Autre paiement de {amount} reçu (référence {reference}) alors que la commande était déjà payée. Vérifiez chez le fournisseur et remboursez le trop-perçu.', { amount: formatMoney(amount, currency, lang), reference: captureId })}`,
    ]);

  /** Sans attendre l'envoi : la commande est enregistrée. */
  const quietly = (task: Promise<unknown>) => void task.catch((e: unknown) => log.warn(e, 'Courriel de commande non envoyé'));

  /* ---------- Commande ---------- */
  async function nextNumber() {
    const counters = store.collection<{ _id: string; value: number }>('shopSettings');
    await counters.updateOne({ _id: 'counter' }, { $setOnInsert: { value: 1000 } }, { upsert: true }).catch(() => undefined);
    return (await counters.findOneAndUpdate({ _id: 'counter' }, { $inc: { value: 1 } }, { returnDocument: 'after' }))!.value;
  }

  async function checkout(cartToken: string | undefined, input: CheckoutInput, lang: Lang): Promise<{ order: OrderDoc; token: string }> {
    if (!license.has('shop')) throw new HttpError(403, 'La boutique ne prend pas de commandes pour le moment.');
    await sweep().catch((e: unknown) => log.warn(e, 'Boutique'));
    // Dans la file du panier : un ajout en cours ne doit pas recréer le panier une fois commandé.
    return lock(() => place(cartToken, input, lang));
  }

  async function place(cartToken: string | undefined, input: CheckoutInput, lang: Lang): Promise<{ order: OrderDoc; token: string }> {
    const cart = await cartOf(cartToken);
    const current = await view(cart, lang);
    if (!cart || !current.items.length) throw new HttpError(409, 'Votre panier est vide.');
    if (current.items.some((i) => !i.product)) throw new HttpError(409, 'Un article du panier n’est plus en vente : retirez-le.');
    if (current.promoProblem) throw new HttpError(409, current.promoProblem);
    const shop = current.settings;
    const shippingMethod = current.needsShipping ? shop.shippingMethods.find((m) => m.id === input.shipping) ?? null : null;
    if (current.needsShipping && !shippingMethod) throw new HttpError(400, 'Choisissez un mode de livraison.');
    if (shippingMethod?.needsAddress && !input.address) throw new HttpError(400, 'Indiquez l’adresse de livraison.');

    const lines: OrderLine[] = current.items.map(({ line, product, variant, unitPrice }) => {
      const p = product!;
      // Le produit a pu changer depuis l'ajout au panier.
      const missing = p.fields.find((f) => f.required && !line.answers[f.name]) || p.fileRequests.find((f) => f.required && !line.files.some((x) => x.requestId === f.id));
      if (missing) throw new HttpError(409, '« {name} » : il manque « {label} ». Retirez l’article et ajoutez-le de nouveau.', undefined, { name: p.name, label: missing.label });
      const cost = variant ? variant.cost : p.cost;
      return {
        ...(cost && { cost }),
        productId: p._id, variantId: line.variantId, name: p.name, variantName: variant?.name ?? '', sku: variant?.sku ?? '',
        unitPrice, qty: line.qty, taxable: p.taxable, shippable: p.shippable,
        ...(p.handout && { handout: true }),
        ...(p.kind === 'don' && { donation: true }),
        answers: p.fields.flatMap((f) => (line.answers[f.name] === undefined || line.answers[f.name] === '' ? [] : [{ label: f.label, value: line.answers[f.name]! }])),
        files: line.files.map((f) => ({ fileId: f.fileId, name: f.name, type: f.type, size: f.size, label: p.fileRequests.find((r) => r.id === f.requestId)?.label ?? '' })),
      };
    });
    const totals = priceOrder(lines, { promo: current.promo, shipping: shippingMethod?.price ?? 0, freeShippingFrom: shop.freeShippingFrom, taxes: shop.taxes });
    const offered = await methods(shop);
    const free = totals.total === 0;
    const chosen = free ? null : offered.find((m) => m.value === input.payment);
    if (!free && !chosen) throw new HttpError(400, 'Choisissez un mode de paiement.');
    const method: PayMethod = chosen && !chosen.value.startsWith('offline:') ? (chosen.value as PayMethod) : 'offline';
    const t = createT(lang);

    // Le panier est retiré en premier : un double envoi ne fait qu'une commande.
    if (!(await store.carts.deleteOne({ _id: cart._id })).deletedCount) throw new HttpError(409, 'Cette commande a déjà été envoyée.');
    let reserved: Reserved | null = null;
    try {
      reserved = await reserve(lines, current.promo);
      const token = newToken();
      const now = new Date().toISOString();
      const order: OrderDoc = {
        _id: newId(),
        number: await nextNumber(),
        status: free ? 'paid' : 'pending',
        customer: { name: input.name, email: input.email, ...(input.phone && { phone: input.phone }) },
        ...(input.userId && { userId: input.userId }),
        address: shippingMethod?.needsAddress ? input.address : null,
        shippingMethod,
        lines,
        totals,
        currency: shop.currency,
        promoCode: current.promo?.code ?? '',
        note: input.note,
        payment: {
          method,
          label: free ? t('Aucun paiement requis') : method === 'offline' ? chosen!.label : method === 'paypal' ? 'PayPal' : method === 'square' ? t('Carte de crédit (Square)') : t('Carte de crédit (Stripe)'),
          ...(method === 'offline' && chosen && { reference: chosen.value.slice('offline:'.length) }),
        },
        tracking: '',
        history: [{ at: now, status: free ? 'paid' : 'pending', by: '' }],
        createdAt: now,
        ...(input.acceptedTerms && { termsAcceptedAt: now }),
        tokens: [digest(token)],
        lang,
        expiresAt: method === 'offline' ? 0 : Date.now() + PAY_WINDOW,
        reserved,
      };
      await store.orders.insertOne(order);
      quietly(deliver(order, 'created'));
      if (method === 'offline') quietly(notifySeller(order));
      return { order, token };
    } catch (e) {
      await release(reserved);
      await store.carts.insertOne(cart);
      throw e;
    }
  }

  const byToken = (token: string) => store.orders.findOne({ tokens: digest(token) });

  /* ---------- Statuts ---------- */
  const entry = (order: OrderDoc, status: OrderStatus, by: string) => [...order.history, { at: new Date().toISOString(), status, by }];

  /** Ne change rien à une commande déjà payée : le même avis peut arriver plusieurs fois. */
  async function markPaid(id: string, by: string, payment: Partial<Order['payment']> = {}): Promise<OrderDoc | null> {
    const prev = await store.orders.findOne({ _id: id });
    if (!prev || (prev.status !== 'pending' && prev.status !== 'cancelled')) return prev;
    const next = await store.orders.findOneAndUpdate(
      { _id: id, status: prev.status },
      { $set: { status: 'paid', payment: { ...prev.payment, ...payment }, history: entry(prev, 'paid', by), expiresAt: 0 } },
      { returnDocument: 'after' },
    );
    // Un autre traitement a changé la commande entre-temps : on relit.
    if (!next) return markPaid(id, by, payment);
    if (!next.reserved) {
      // Payée après son annulation : le stock et le code ont été rendus.
      const promo = next.promoCode ? await store.promos.findOne({ code: next.promoCode }) : null;
      const reserved = await reserve(next.lines, promo).catch(() => null);
      await store.orders.updateOne({ _id: id }, { $set: { reserved, stockWarning: !reserved } });
    }
    const order = (await store.orders.findOne({ _id: id }))!;
    quietly(deliver(order, 'paid'));
    if (order.payment.method !== 'offline') quietly(notifySeller(order));
    return order;
  }

  /** Un lien Square n'expire pas : il est supprimé quand la commande n'attend plus de paiement. */
  async function dropLink(order: OrderDoc) {
    if (order.payment.method !== 'square' || !order.payment.reference) return;
    const keys = (await pay())?.square;
    if (keys) await square(keys, request).cancel(order.payment.reference).catch((e: unknown) => log.warn(e, 'Lien de paiement Square non supprimé'));
  }

  async function setStatus(order: OrderDoc, status: OrderStatus, by: string, tracking?: string): Promise<OrderDoc> {
    const patch = tracking === undefined ? {} : { tracking };
    if (status === order.status) {
      await store.orders.updateOne({ _id: order._id }, { $set: patch });
      return { ...order, ...patch };
    }
    if (!ORDER_NEXT[order.status].includes(status)) throw new HttpError(409, 'Ce changement de statut n’est pas possible.');
    if (status === 'paid') {
      const paid = (await markPaid(order._id, by))!;
      // Payée à la main : le lien ne doit pas servir une seconde fois.
      if (order.status === 'pending') await dropLink(order);
      return paid;
    }
    const next = await store.orders.findOneAndUpdate(
      { _id: order._id, status: order.status },
      { $set: { ...patch, status, history: entry(order, status, by), expiresAt: 0, ...(status === 'cancelled' && { reserved: null }) } },
      { returnDocument: 'after' },
    );
    if (!next) throw new HttpError(409, 'La commande a changé entre-temps : rechargez la page.');
    if (status === 'cancelled') {
      await release(order.reserved);
      await dropLink(order);
    }
    if (status !== 'done') quietly(deliver(next, status as Event));
    return next;
  }

  /* ---------- Remise à la porte ---------- */
  /** Rangs des lignes à remettre. Un produit coché après la vente compte aussi. */
  async function tracker() {
    const flagged = new Set((await store.products.find({ handout: true }).toArray()).map((p) => p._id));
    return (order: Order) => order.lines.flatMap((l, i) => (l.handout || l.delivered || flagged.has(l.productId) ? [i] : []));
  }

  const handoutOrder = (o: OrderDoc, tracked: number[]): HandoutOrder => ({
    _id: o._id, number: o.number, status: o.status,
    customer: { name: o.customer.name, email: o.customer.email },
    total: o.totals.total, currency: o.currency,
    lines: tracked.map((index) => {
      const { productId, name, variantName, qty, delivered = 0, answers } = o.lines[index]!;
      return { index, productId, name, variantName, qty, delivered, answers };
    }),
    log: o.handouts ?? [],
  });

  /** Note une remise (`qty` négative pour l'annuler), après avoir encaissé si `collect`. */
  async function hand(order: OrderDoc, index: number, qty: number, by: string, collect: boolean): Promise<HandoutOrder> {
    const tracked = (await tracker())(order);
    const line = order.lines[index];
    if (!line || !tracked.includes(index)) throw new HttpError(404, 'Cet article n’est pas à remettre.');
    if (order.status === 'cancelled' || order.status === 'refunded') throw new HttpError(409, 'Commande annulée ou remboursée : ne rien remettre.');
    const delivered = (line.delivered ?? 0) + qty;
    if (delivered > line.qty) throw new HttpError(409, 'Déjà remis : {n} sur {total}.', undefined, { n: line.delivered ?? 0, total: line.qty });
    if (delivered < 0) throw new HttpError(409, 'Il n’y a aucune remise à annuler.');
    const reread = async () => (await store.orders.findOne({ _id: order._id }))!;
    if (order.status === 'pending') {
      if (!collect || qty < 0) throw new HttpError(409, 'Cette commande n’est pas payée.');
      await setStatus(order, 'paid', by);
      return hand(await reread(), index, qty, by, false);
    }
    const next = await store.orders.findOneAndUpdate(
      // Sans remise encore, le champ est absent : `null` le désigne.
      { _id: order._id, status: order.status, handoutRev: order.handoutRev ?? null },
      {
        $set: {
          lines: order.lines.map((l, i) => (i === index ? { ...l, delivered } : l)),
          handouts: [...(order.handouts ?? []), { at: new Date().toISOString(), by, line: index, qty }],
          handoutRev: (order.handoutRev ?? 0) + 1,
        },
      },
      { returnDocument: 'after' },
    );
    // Une autre porte a écrit entre-temps : les quantités sont revérifiées.
    return next ? handoutOrder(next, tracked) : hand(await reread(), index, qty, by, collect);
  }

  /** Suppression définitive, fichiers compris : réservée aux commandes annulées. */
  async function remove(order: OrderDoc) {
    if (order.status !== 'cancelled') throw new HttpError(409, 'Annulez d’abord la commande.');
    for (const f of order.lines.flatMap((l) => l.files)) await store.shopFiles.delete(f.fileId).catch(() => undefined);
    await store.orders.deleteOne({ _id: order._id });
  }

  /* ---------- Paiements en ligne ---------- */
  async function provider(method: PayMethod) {
    const keys = await pay();
    if (method === 'stripe' && keys?.stripe) return stripe(keys.stripe, request);
    if (method === 'paypal' && keys?.paypal) return paypal(keys.paypal, request);
    if (method === 'square' && keys?.square) return square(keys.square, request);
    return null;
  }

  /** Note sur la commande un paiement autre que celui qui l'a réglée. Le même avis répété n'est noté qu'une fois. */
  const noteExtra = (id: string, payment: Payment) =>
    lock(async () => {
      const order = await store.orders.findOne({ _id: id });
      const { captureId, amount = 0, currency = order?.currency ?? '' } = payment;
      if (!order || !captureId || order.payment.captureId === captureId || order.extraPayments?.some((p) => p.captureId === captureId)) return;
      await store.orders.updateOne({ _id: id }, { $set: { extraPayments: [...(order.extraPayments ?? []), { at: new Date().toISOString(), captureId, amount, currency }] } });
      log.warn({ order: order.number, captureId, amount, currency }, 'Paiement reçu pour une commande déjà payée : à vérifier chez le fournisseur');
      quietly(alertSeller(order, captureId, amount, currency));
    });

  /** Applique ce que dit le fournisseur. Le montant et la devise doivent être ceux de la commande. */
  async function apply(order: OrderDoc, payment: Payment, reference?: string): Promise<void> {
    if (payment.state === 'processing') {
      if (order.status === 'pending') await store.orders.updateOne({ _id: order._id, status: 'pending' }, { $set: { expiresAt: 0 } });
      return;
    }
    if (payment.state !== 'paid') return;
    const expected = payment.amount === order.totals.total && payment.currency === order.currency;
    const current = expected
      ? await markPaid(order._id, '', { ...(reference && { reference }), ...(payment.captureId && { captureId: payment.captureId }) })
      : await store.orders.findOne({ _id: order._id });
    if (!current) return;
    if (current.status !== 'pending' && current.status !== 'cancelled') await noteExtra(current._id, payment);
    else if (!expected) log.warn({ order: order.number, amount: payment.amount, currency: payment.currency }, 'Paiement d’un montant différent de la commande : non enregistré');
  }

  /** Relit le paiement chez le fournisseur, et encaisse une commande PayPal approuvée. */
  async function reconcile(order: OrderDoc, reference = order.payment.reference) {
    if (order.payment.method === 'offline' || !reference) return;
    const api = await provider(order.payment.method);
    if (!api) return;
    // Une commande annulée n'est jamais encaissée.
    await apply(order, await api.check(reference, order.status === 'pending'), reference);
  }

  /** Adresse où payer, ou `null` si la commande est déjà payée. */
  async function payUrl(order: OrderDoc, returnUrl: string, cancelUrl: string): Promise<string | null> {
    if (order.status !== 'pending' || order.payment.method === 'offline') return null;
    if (!license.has('shop') || !env.publicUrl) throw new HttpError(409, 'Le paiement en ligne n’est pas disponible pour le moment.');
    const api = await provider(order.payment.method);
    if (!api) throw new HttpError(409, 'Le paiement en ligne n’est pas disponible pour le moment.');
    if (order.payment.reference) {
      const known = await api.check(order.payment.reference, true);
      await apply(order, known);
      if (known.state === 'paid' || known.state === 'processing') return null;
      if (known.state === 'open' && known.url) return known.url;
    }
    const expiresAt = Date.now() + PAY_WINDOW;
    const t = createT(order.lang);
    const started = await api.start({ orderId: order._id, label: t('Commande n° {n}', { n: order.number }), total: order.totals.total, currency: order.currency, email: order.customer.email, expiresAt, returnUrl, cancelUrl });
    await store.orders.updateOne({ _id: order._id }, { $set: { payment: { ...order.payment, reference: started.reference }, expiresAt } });
    return started.url;
  }

  /* ---------- Entretien ---------- */
  let sweeping: Promise<void> | null = null;
  async function clean(now: number) {
    for (const cart of await store.carts.find({ expiresAt: { $lt: now } }).toArray()) {
      if ((await store.carts.deleteOne({ _id: cart._id })).deletedCount) await removeFiles(cart.lines.flatMap((l) => l.files));
    }
    for (const found of await store.orders.find({ status: 'pending', expiresAt: { $gt: 0, $lt: now } }).toArray()) {
      try {
        // Un paiement dont l'avis s'est perdu ne doit pas être annulé.
        await reconcile(found);
      } catch (e) {
        log.warn(e, 'Paiement non vérifié : commande gardée');
        continue;
      }
      const order = await store.orders.findOne({ _id: found._id });
      if (order?.status === 'pending' && order.expiresAt && order.expiresAt < now) await setStatus(order, 'cancelled', '').catch((e: unknown) => log.warn(e, 'Boutique'));
    }
  }
  /** Paniers abandonnés et commandes en ligne restées impayées. */
  const sweep = (now = Date.now()) => (sweeping ??= clean(now).finally(() => (sweeping = null)));

  let timer: NodeJS.Timeout | undefined;
  return {
    open: () => license.has('shop'),
    settings,
    cartOf,
    add,
    setQty,
    setPromo,
    view,
    methods,
    checkout,
    byToken,
    setStatus,
    markPaid,
    remove,
    invoice,
    tracker,
    handoutOrder,
    hand,
    apply,
    reconcile,
    payUrl,
    provider,
    sweep,
    request,
    keys: pay,
    start() {
      timer = setInterval(() => void sweep().catch((e: unknown) => log.warn(e, 'Boutique')), SWEEP_INTERVAL).unref();
    },
    async stop() {
      clearInterval(timer);
      await sweeping;
    },
  };
}
export type Shop = ReturnType<typeof createShop>;
