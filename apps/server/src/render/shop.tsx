// Pages publiques de la boutique : catalogue, produit, panier, commande, et avis des fournisseurs de paiement.
// Tout fonctionne sans JavaScript pour une personne connectée; un visiteur en a besoin pour commander.
import { toDataURL } from 'qrcode';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { ReactNode } from 'react';
import { z } from 'zod';
import { Field, formatDate, ProductGrid, productImage, type RenderContext } from '@ologic/blocks';
import { createT, formatMoney, localProduct, localShopSettings, MAX_PRICE, ORDER_STATUS, PER_PAGE_CHOICES, prefixed, priceOrder, secondLang, SHOP_LAYOUTS, stockKey, validateSubmission, zAddress, zEmail, zPhone, type FieldValues, type Product, type ShopLayout, type T } from '@ologic/shared';
import type { SendView } from '../auth/members';
import { sessionUser } from '../auth/plugin';
import { checkCaptcha, newChallenge } from '../captcha';
import type { Env } from '../env';
import { HttpError, notFound } from '../errors';
import { pageLang, translateIssue } from '../i18n';
import { paidAt } from '../shop/invoice';
import { centsOf, paypal, squarePayment, stripePayment, verifySquareSignature, verifyStripeSignature } from '../shop/providers';
import { CART_DAYS, MAX_FILE, MAX_QTY, PAY_WINDOW, type CartView, type Shop, type Upload, validDonation } from '../shop/service';
import type { OrderDoc, Store } from '../store';
import { getSettings, productsFor } from './context';

export const CART_COOKIE = 'ol_cart';
/** Identifiant des défis anti-robot de la commande. */
const CHECKOUT = 'commande';
/** Préfixe des champs de personnalisation, pour ne pas écraser les champs fixes. */
const PREFIX = 'q_';
/** Pictogrammes des présentations : quatre cases, ou trois lignes. */
const VIEW_ICONS: Record<ShopLayout, string> = { grid: 'M3 3h8v8H3zm10 0h8v8h-8zM3 13h8v8H3zm10 0h8v8h-8z', list: 'M3 4h18v4H3zm0 6h18v4H3zm0 6h18v4H3z' };

const zCheckout = z.object({
  name: z.string().trim().min(1, 'Nom requis').max(200),
  email: zEmail,
  phone: zPhone.default(''),
  note: z.string().trim().max(1000, 'Note trop longue').default(''),
  shipping: z.string().max(64).default(''),
  payment: z.string().max(80).default(''),
  terms: z.string().max(10).default(''),
});

export function registerShopPages(app: FastifyInstance, { store, env, shop, view, context, page, missing }: {
  store: Store; env: Env; shop: Shop; view: SendView;
  /** Contexte de rendu de la requête, pour les vignettes. */
  context: (req: FastifyRequest) => Promise<RenderContext>;
  /** Affiche la page publiée à cette adresse, s'il y en a une. */
  page: (req: FastifyRequest, reply: FastifyReply, slug: string) => Promise<FastifyReply | null>;
  missing: (req: FastifyRequest, reply: FastifyReply) => Promise<unknown>;
}) {
  const limit = (max: number) => ({ config: { rateLimit: { max, timeWindow: '1 minute' } }, bodyLimit: 64 * 1024 });
  const at = (req: FastifyRequest, path: string) => prefixed(req.raw.olLang ? `/${req.raw.olLang}` : '', path);
  const str = (v: unknown) => (typeof v === 'string' ? v : '');
  const body = (req: FastifyRequest) => (req.body ?? {}) as Record<string, unknown>;
  const wantsJson = (req: FastifyRequest) => Boolean(req.headers.accept?.includes('application/json'));
  const cookie = (req: FastifyRequest) => req.cookies[CART_COOKIE];

  async function locale(req: FastifyRequest) {
    const [site, lang] = await Promise.all([getSettings(store), pageLang(store, req)]);
    const second = req.raw.olLang && req.raw.olLang === secondLang(site) ? req.raw.olLang : null;
    return { site, lang, second, t: createT(lang), language: second ?? site.language };
  }
  type Locale = Awaited<ReturnType<typeof locale>>;

  const Note = ({ text, error }: { text: string; error?: boolean }) => <p className="ol-form-status" role={error ? 'alert' : 'status'} data-state={error ? 'error' : 'ok'}>{text}</p>;
  const cartLink = (req: FastifyRequest, t: T) => <p><a href={at(req, '/boutique/panier')}>{t('Voir le panier')}</a></p>;

  /* ---------- Catalogue ---------- */
  app.get<{ Querystring: { categorie?: string; vue?: string; nombre?: string; page?: string } }>('/boutique', async (req, reply) => {
    // Une page publiée à cette adresse remplace le catalogue.
    const own = await page(req, reply, 'boutique');
    if (own) return own;
    const { second, t } = await locale(req);
    const all = await productsFor(store, second);
    if (!all.length) return missing(req, reply);
    const settings = localShopSettings(await shop.settings(), second);
    const categories = [...new Set(all.map((p) => p.category).filter(Boolean))].sort((a, b) => a.localeCompare(b));
    const chosen = str(req.query.categorie);
    const products = chosen ? all.filter((p) => p.category === chosen) : all;

    const choice = settings.visitorChoice;
    const sizes = [...new Set([...PER_PAGE_CHOICES, settings.perPage])].sort((a, b) => a - b);
    const asView = choice ? str(req.query.vue) : '';
    const layout: ShopLayout = asView === 'liste' ? 'list' : asView === 'cartes' ? 'grid' : settings.layout;
    const asked = choice ? Number(str(req.query.nombre)) : 0;
    const size = sizes.includes(asked) ? asked : settings.perPage;
    const pages = Math.max(1, Math.ceil(products.length / size));
    const number = Math.min(pages, Math.max(1, Math.trunc(Number(str(req.query.page))) || 1));

    /** Adresse du catalogue avec les choix en cours, sauf ceux qu'on remplace; les valeurs par défaut sont omises. */
    const to = (patch: { categorie?: string; vue?: ShopLayout; nombre?: number; page?: number }) => {
      const next = { categorie: chosen, vue: layout, nombre: size, page: 1, ...patch };
      const query = new URLSearchParams({
        ...(next.categorie && { categorie: next.categorie }),
        ...(next.vue !== settings.layout && { vue: next.vue === 'list' ? 'liste' : 'cartes' }),
        ...(next.nombre !== settings.perPage && { nombre: String(next.nombre) }),
        ...(next.page > 1 && { page: String(next.page) }),
      }).toString();
      return at(req, '/boutique') + (query && `?${query}`);
    };
    const option = (key: string, href: string, label: ReactNode, current: boolean, index: number) => (
      <span key={key}>{index > 0 && ' · '}<a href={href} aria-current={current ? 'true' : undefined}>{label}</a></span>
    );
    const ctx = await context(req);
    return view(req, reply, settings.title || t('Boutique'), (
      <>
        {settings.message && <p className="ol-text-pre ol-shop-message">{settings.message}</p>}
        {categories.length > 1 && (
          <p className="ol-shop-choices">{['', ...categories].map((c, i) => option(c, to({ categorie: c }), c || t('Tout'), c === chosen, i))}</p>
        )}
        {choice && (
          <div className="ol-shop-bar">
            <div className="ol-shop-views" role="group" aria-label={t('Présentation')}>
              {(Object.keys(SHOP_LAYOUTS) as ShopLayout[]).map((v) => (
                <a key={v} href={to({ vue: v })} aria-current={v === layout ? 'true' : undefined}>
                  <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><path d={VIEW_ICONS[v]} /></svg>
                  {t(SHOP_LAYOUTS[v])}
                </a>
              ))}
            </div>
            <div className="ol-shop-sizes" role="group" aria-label={t('Par page')}>
              <span className="ol-meta" aria-hidden="true">{t('Par page')}</span>
              {sizes.map((n) => <a key={n} href={to({ nombre: n })} aria-current={n === size ? 'true' : undefined}>{n}</a>)}
            </div>
          </div>
        )}
        {cartLink(req, t)}
        <ProductGrid products={products.slice((number - 1) * size, number * size)} ctx={ctx} columns={settings.columns} layout={layout} />
        {pages > 1 && (
          <nav aria-label={t('Pages du catalogue')}>
            <p>
              {number > 1 && <a href={to({ page: number - 1 })} rel="prev">{t('Précédent')}</a>}
              {' '}{t('Page {page} de {pages}', { page: number, pages })}{' '}
              {number < pages && <a href={to({ page: number + 1 })} rel="next">{t('Suivant')}</a>}
            </p>
          </nav>
        )}
      </>
    ), { noindex: false });
  });

  /* ---------- Produit ---------- */
  const findProduct = (slug: string) => store.products.findOne({ slug, status: 'published' });

  async function showProduct(req: FastifyRequest, reply: FastifyReply, found: Product, loc: Locale, note?: { text: string; error?: boolean }) {
    const { second, t, language } = loc;
    const p = localProduct(found, second);
    const settings = await shop.settings();
    const money = (cents: number) => formatMoney(cents, settings.currency, language);
    const stock = new Map((await store.shopStock.find().toArray()).map((s) => [s._id, s.quantity]));
    const left = (variantId: string, tracked: boolean) => (tracked ? (stock.get(stockKey(p._id, variantId)) ?? 0) : Infinity);
    const options = p.variants.map((v) => ({ ...v, left: left(v.id, v.trackStock) }));
    const remaining = p.variants.length ? Math.max(0, ...options.map((o) => o.left)) : left('', p.trackStock);
    let form: ReactNode;
    if (!shop.open()) form = <p>{t('La boutique ne prend pas de commandes pour le moment.')}</p>;
    else if (!remaining) form = <p>{t('Épuisé')}</p>;
    else {
      const first = options.find((o) => o.left > 0)?.id;
      const donation = p.kind === 'don';
      form = (
        <form className="ol-member" method="post" action={at(req, `/boutique/produit/${p.slug}`)} encType={p.fileRequests.length ? 'multipart/form-data' : undefined}>
          {options.length > 0 && (
            <fieldset className="ol-field">
              <legend>{t('Choix')}</legend>
              {options.map((o) => (
                <label key={o.id} className="ol-check">
                  <input type="radio" name="variant" value={o.id} required disabled={!o.left} defaultChecked={o.id === first} /> {o.name} — {money(o.price)}{!o.left && ` (${t('Épuisé')})`}
                </label>
              ))}
            </fieldset>
          )}
          {donation && p.donation.amounts.length > 0 && (
            <fieldset className="ol-field">
              <legend>{t('Montant')}</legend>
              {p.donation.amounts.map((cents, i) => (
                <label key={i} className="ol-check"><input type="radio" name="amount" value={cents} defaultChecked={i === 0} /> {money(cents)}</label>
              ))}
            </fieldset>
          )}
          {donation && (
            <div className="ol-field">
              <label htmlFor="p-other">{p.donation.amounts.length ? t('Autre montant') : t('Montant')}</label>
              <input id="p-other" name="other" type="number" inputMode="decimal" step="0.01" min={p.donation.min / 100} max={MAX_PRICE / 100} required={!p.donation.amounts.length} />
              <small>{t('Minimum : {amount}', { amount: money(p.donation.min) })}</small>
            </div>
          )}
          {p.fields.length > 0 && <div className="ol-fields">{p.fields.map((f) => <Field key={f.id} t={t} f={{ ...f, name: PREFIX + f.name }} id={`p-${f.name}`} />)}</div>}
          {p.fileRequests.map((f) => (
            <div className="ol-field" key={f.id}>
              <label htmlFor={`f-${f.id}`}>{f.label}{f.required && <span className="ol-required" aria-hidden="true"> *</span>}</label>
              <input id={`f-${f.id}`} type="file" name={`f_${f.id}`} accept="image/jpeg,image/png,image/gif,image/webp,image/avif,application/pdf" required={f.required} />
              <small>{f.help || t('Image ou PDF, 15 Mo au maximum.')}</small>
            </div>
          ))}
          {!donation && <div className="ol-field"><label htmlFor="p-qty">{t('Quantité')}</label><input id="p-qty" name="qty" type="number" min={1} max={Math.min(MAX_QTY, remaining)} defaultValue={1} required /></div>}
          <button type="submit" className="ol-button ol-button-solid">{donation ? t('Faire un don') : t('Ajouter au panier')}</button>
        </form>
      );
    }
    const site = env.publicUrl || `${req.protocol}://${req.host}`;
    const address = site + at(req, `/boutique/produit/${p.slug}`);
    const prices = (p.variants.length ? p.variants.map((v) => v.price) : [p.price]).map((c) => c / 100);
    const jsonLd = p.kind === 'don' ? undefined : {
      '@context': 'https://schema.org', '@type': 'Product', name: p.name,
      ...(p.description && { description: p.description.slice(0, 5000) }),
      ...(p.images.length > 0 && { image: p.images.map((src) => new URL(productImage(src, 960), site).href) }),
      offers: {
        ...(new Set(prices).size > 1
          ? { '@type': 'AggregateOffer', lowPrice: Math.min(...prices).toFixed(2), highPrice: Math.max(...prices).toFixed(2), offerCount: prices.length }
          : { '@type': 'Offer', price: prices[0]!.toFixed(2) }),
        priceCurrency: settings.currency,
        availability: `https://schema.org/${remaining ? 'InStock' : 'OutOfStock'}`,
        url: address,
      },
    };
    return view(req, reply, p.name, (
      <>
        {p.images.length > 0 && <div className="ol-product-images">{p.images.map((src, i) => <img key={i} src={productImage(src, i ? 480 : 960)} alt={i ? '' : p.name} />)}</div>}
        {!p.variants.length && p.kind !== 'don' && <p><strong>{money(p.price)}</strong></p>}
        {p.description && <p className="ol-text-pre">{p.description}</p>}
        {note && <Note {...note} />}
        {form}
        {cartLink(req, t)}
        <p><a href={at(req, '/boutique')}>{t('Retour à la boutique')}</a></p>
      </>
    ), { noindex: false, description: p.description.slice(0, 200), image: p.images[0], canonical: address, jsonLd });
  }

  type BySlug = { Params: { slug: string } };
  app.get<BySlug>('/boutique/produit/:slug', async (req, reply) => {
    const found = await findProduct(req.params.slug);
    return found ? showProduct(req, reply, found, await locale(req)) : missing(req, reply);
  });

  /** Champs et fichiers d'un envoi, simple ou multiple. */
  async function readForm(req: FastifyRequest): Promise<{ values: Record<string, unknown>; uploads: Upload[] }> {
    if (!req.isMultipart()) return { values: body(req), uploads: [] };
    const values: Record<string, unknown> = {};
    const uploads: Upload[] = [];
    for await (const part of req.parts({ limits: { fileSize: MAX_FILE, files: 5, fields: 100, fieldSize: 64 * 1024 } })) {
      if (part.type === 'file') {
        const content = await part.toBuffer();
        if (part.fieldname.startsWith('f_') && content.length) uploads.push({ requestId: part.fieldname.slice(2), name: part.filename || 'fichier', content });
      } else {
        const prev = values[part.fieldname];
        values[part.fieldname] = prev === undefined ? part.value : [prev, part.value].flat();
      }
    }
    return { values, uploads };
  }

  app.post<BySlug>('/boutique/produit/:slug', limit(20), async (req, reply) => {
    const found = await findProduct(req.params.slug);
    if (!found) return missing(req, reply);
    const loc = await locale(req);
    const { lang, t, second } = loc;
    const refuse = (code: number, text: string) => {
      reply.code(code);
      return showProduct(req, reply, found, loc, { text, error: true });
    };
    if (!shop.open()) return refuse(403, t('La boutique ne prend pas de commandes pour le moment.'));
    let form: Awaited<ReturnType<typeof readForm>>;
    try {
      form = await readForm(req);
    } catch (e) {
      const code = (e as { code?: string }).code;
      if (code === 'FST_REQ_FILE_TOO_LARGE') return refuse(413, t('Fichier trop volumineux (maximum 15 Mo)'));
      if (code === 'FST_FILES_LIMIT') return refuse(413, t('Trop de fichiers.'));
      throw e;
    }
    const { values, uploads } = form;
    const p = localProduct(found, second);
    const variantId = p.variants.length ? str(values.variant) : '';
    if (p.variants.length && !p.variants.some((v) => v.id === variantId)) return refuse(400, t('Choisissez une option.'));
    const qty = Number(values.qty ?? 1);
    if (!Number.isInteger(qty) || qty < 1 || qty > MAX_QTY) return refuse(400, t('Quantité invalide'));
    const answers = validateSubmission({ fields: p.fields }, Object.fromEntries(p.fields.map((f) => [f.name, values[PREFIX + f.name]])));
    const failed = p.fields.find((f) => answers.errors[f.name]);
    if (failed) return refuse(400, `${failed.label} : ${translateIssue(lang, answers.errors[failed.name]!)}`);
    const requested = uploads.filter((u, i) => p.fileRequests.some((f) => f.id === u.requestId) && uploads.findIndex((x) => x.requestId === u.requestId) === i);
    const missingFile = p.fileRequests.find((f) => f.required && !requested.some((u) => u.requestId === f.id));
    if (missingFile) return refuse(400, t('Joignez le fichier « {label} ».', { label: missingFile.label }));
    let amount: number | undefined;
    if (p.kind === 'don') {
      // Un montant saisi l'emporte sur le montant proposé.
      const other = str(values.other).trim().replace(',', '.');
      amount = other ? (/^\d+(\.\d{1,2})?$/.test(other) ? Math.round(Number(other) * 100) : NaN) : Number(str(values.amount) || NaN);
      if (!validDonation(p, amount)) return refuse(400, t('Indiquez un montant d’au moins {amount}.', { amount: formatMoney(p.donation.min, (await shop.settings()).currency, loc.language) }));
    }
    let token: string;
    try {
      token = await shop.add(cookie(req), { product: found, variantId, qty, amount, answers: answers.values as FieldValues }, requested);
    } catch (e) {
      if (e instanceof HttpError) return refuse(e.statusCode, e.localized(lang));
      throw e;
    }
    reply.setCookie(CART_COOKIE, token, { path: '/', httpOnly: true, sameSite: 'lax', secure: req.protocol === 'https', maxAge: CART_DAYS * 86400 });
    return reply.redirect(at(req, '/boutique/panier'), 303);
  });

  /* ---------- Panier ---------- */
  const answerText = (t: T, v: FieldValues[string]) => (Array.isArray(v) ? v.join(', ') : v === true ? t('Oui') : v === false ? t('Non') : v);

  async function showCart(req: FastifyRequest, reply: FastifyReply, loc: Locale, note?: { text: string; error?: boolean }) {
    const { t, lang, language, site } = loc;
    const current: CartView = await shop.view(await shop.cartOf(cookie(req)), lang);
    const { items, settings, subtotal, discount, promo, promoProblem, needsShipping } = current;
    const money = (cents: number) => formatMoney(cents, settings.currency, language);
    const title = t('Panier');
    if (!items.length)
      return view(req, reply, title, (
        <>
          {note && <Note {...note} />}
          <p>{t('Votre panier est vide.')}</p>
          <p><a href={at(req, '/boutique')}>{t('Retour à la boutique')}</a></p>
        </>
      ));
    const user = await sessionUser(store, req);
    const methods = await shop.methods(settings);
    // Le même calcul qu'à la commande, pour chaque mode de livraison.
    const quote = (shipping: number) => priceOrder(current.priced, { promo: promoProblem ? null : promo, shipping, freeShippingFrom: settings.freeShippingFrom, taxes: settings.taxes });
    const shippingChoices = needsShipping ? settings.shippingMethods.map((m) => ({ ...m, totals: quote(m.price) })) : [];
    const totalsTable = (totals: ReturnType<typeof quote>, method?: string, index?: number) => (
      <table key={index ?? 'total'} className={index === undefined ? 'ol-totals' : `ol-totals ol-totals-${index}`}>
        <tbody>
          <tr><td>{t('Sous-total')}</td><td>{money(totals.subtotal)}</td></tr>
          {totals.discount > 0 && <tr><td>{t('Rabais')}</td><td>-{money(totals.discount)}</td></tr>}
          {method && <tr><td>{method}</td><td>{totals.shipping ? money(totals.shipping) : t('Gratuite')}</td></tr>}
          {totals.taxes.map((x) => <tr key={x.name}><td>{x.name} ({x.rate.toLocaleString(language)} %)</td><td>{money(x.amount)}</td></tr>)}
          <tr><th>{t('Total')}</th><th>{money(totals.total)}</th></tr>
        </tbody>
      </table>
    );
    const terms = [
      ...(settings.termsUrl ? [{ href: settings.termsUrl, label: t('les conditions de vente et de retour') }] : []),
      ...(settings.privacyUrl ? [{ href: settings.privacyUrl, label: t('la politique de confidentialité') }] : []),
    ];
    const blocked = !shop.open() ? t('La boutique ne prend pas de commandes pour le moment.')
      : needsShipping && !settings.shippingMethods.length ? t('La boutique n’a pas encore de mode de livraison.')
        : !methods.length && subtotal - discount > 0 ? t('La boutique n’a pas encore de mode de paiement.') : '';
    const action = at(req, '/boutique/panier');
    return view(req, reply, title, (
      <>
        {note && <Note {...note} />}
        {items.map(({ line, product, variant, unitPrice, left }) => (
          <div className="ol-cart-line" key={line.id}>
            {product?.images[0] && <img src={productImage(product.images[0], 480)} alt="" />}
            <div>
              <p><strong>{product?.name ?? t('Article qui n’est plus en vente')}</strong>{variant && ` — ${variant.name}`}</p>
              {product && product.fields.filter((f) => line.answers[f.name] !== undefined && line.answers[f.name] !== '').map((f) => <p className="ol-meta" key={f.id}>{f.label} : {answerText(t, line.answers[f.name]!)}</p>)}
              {line.files.map((f) => <p className="ol-meta" key={f.fileId}>{t('Fichier : {name}', { name: f.name })}</p>)}
              {left !== null && line.qty > left && <p className="ol-form-status" data-state="error">{t('Il n’en reste que {n} en stock.', { n: left })}</p>}
              {product && (product.kind === 'don' ? <p><strong>{money(unitPrice)}</strong></p> : <p>{money(unitPrice)} × {line.qty} = <strong>{money(unitPrice * line.qty)}</strong></p>)}
            </div>
            {line.amount === undefined && (
              <form method="post" action={action}>
                <input type="hidden" name="line" value={line.id} />
                <label>{t('Quantité')} <input name="qty" type="number" min={1} max={Math.max(1, Math.min(MAX_QTY, left ?? MAX_QTY))} defaultValue={line.qty} required /></label>
                <button type="submit" className="ol-button ol-button-outline">{t('Modifier')}</button>
              </form>
            )}
            <form method="post" action={action}>
              <input type="hidden" name="line" value={line.id} />
              <input type="hidden" name="qty" value="0" />
              <button type="submit" className="ol-button ol-button-outline">{t('Retirer')}</button>
            </form>
          </div>
        ))}
        <form className="ol-member" method="post" action={action}>
          <div className="ol-field"><label htmlFor="c-promo">{t('Code promo')}</label><input id="c-promo" name="promo" maxLength={40} defaultValue={promo?.code} /></div>
          <button type="submit" className="ol-button ol-button-outline">{t('Appliquer')}</button>
        </form>
        {promoProblem && <Note text={t(promoProblem)} error />}
        <h2>{t('Commander')}</h2>
        {blocked ? <>{totalsTable(quote(0))}<p>{blocked}</p></> : (
          <form className={user ? 'ol-member' : 'ol-form'} method="post" action={at(req, '/boutique/commander')} data-captcha={user ? undefined : at(req, '/boutique/panier/captcha')}>
            {!user && <div className="ol-hp" aria-hidden="true"><label>{t('Ne pas remplir')} <input type="text" name="_site_web" tabIndex={-1} autoComplete="off" /></label></div>}
            <div className="ol-field"><label htmlFor="c-name">{t('Nom')}</label><input id="c-name" name="name" autoComplete="name" maxLength={200} defaultValue={user?.name} required /></div>
            <div className="ol-field"><label htmlFor="c-email">{t('Courriel')}</label><input id="c-email" name="email" type="email" autoComplete="email" defaultValue={user?.email} required /></div>
            <div className="ol-field"><label htmlFor="c-phone">{t('Téléphone (facultatif)')}</label><input id="c-phone" name="phone" type="tel" autoComplete="tel" maxLength={40} defaultValue={user?.phone} /></div>
            {needsShipping && (
              <>
                <fieldset className="ol-field">
                  <legend>{t('Livraison')}</legend>
                  {shippingChoices.map((m, i) => (
                    <label key={m.id} className="ol-check"><input type="radio" name="shipping" value={m.id} data-ship={i} required defaultChecked={i === 0} /> {m.label} — {m.totals.shipping ? money(m.totals.shipping) : t('Gratuite')}</label>
                  ))}
                </fieldset>
                {settings.shippingMethods.some((m) => m.needsAddress) && (
                  <fieldset className="ol-field">
                    <legend>{t('Adresse de livraison')}</legend>
                    <div className="ol-fields">
                      {([['line1', t('Adresse'), 'address-line1', false], ['line2', t('Appartement, bureau (facultatif)'), 'address-line2', false], ['city', t('Ville'), 'address-level2', true], ['region', t('Province ou région'), 'address-level1', true], ['postal', t('Code postal'), 'postal-code', true], ['country', t('Pays'), 'country-name', true]] as const).map(([name, label, auto, half]) => (
                        <div key={name} className={`ol-field${half ? ' ol-field-half' : ''}`}><label htmlFor={`c-${name}`}>{label}</label><input id={`c-${name}`} name={name} autoComplete={auto} maxLength={200} defaultValue={name === 'country' ? (site.language.endsWith('US') ? 'United States' : 'Canada') : undefined} /></div>
                      ))}
                    </div>
                  </fieldset>
                )}
              </>
            )}
            {methods.length > 0 && (
              <fieldset className="ol-field">
                <legend>{t('Paiement')}</legend>
                {methods.map((m, i) => (
                  <label key={m.value} className="ol-check"><input type="radio" name="payment" value={m.value} required defaultChecked={i === 0} /> {m.value === 'stripe' ? t('Carte de crédit (Stripe)') : m.value === 'square' ? t('Carte de crédit (Square)') : m.label}</label>
                ))}
              </fieldset>
            )}
            <div className="ol-field"><label htmlFor="c-note">{t('Note (facultative)')}</label><textarea id="c-note" name="note" rows={3} maxLength={1000} /></div>
            <div className="ol-field ol-summary">
              {shippingChoices.length ? shippingChoices.map((m, i) => totalsTable(m.totals, m.label, i)) : totalsTable(quote(0))}
            </div>
            {terms.length > 0 && (
              <label className="ol-field ol-check">
                <input type="checkbox" name="terms" required /> <span>{t('J’accepte')} {terms.map((x, i) => <span key={x.href + i}>{i > 0 && ` ${t('et')} `}<a href={x.href.startsWith('/') ? at(req, x.href) : x.href} target="_blank" rel="noreferrer">{x.label}</a></span>)}.</span>
              </label>
            )}
            {!user && <p className="ol-field ol-nojs">{t('Ce formulaire nécessite JavaScript.')}</p>}
            {!user && <p className="ol-form-status" role="status"></p>}
            <button type="submit" className="ol-button ol-button-solid">{t('Passer la commande')}</button>
          </form>
        )}
        <p><a href={at(req, '/boutique')}>{t('Retour à la boutique')}</a></p>
      </>
    ));
  }

  app.get('/boutique/panier', async (req, reply) => showCart(req, reply, await locale(req)));

  app.post('/boutique/panier', limit(60), async (req, reply) => {
    const b = body(req);
    if (typeof b.promo === 'string') await shop.setPromo(cookie(req), b.promo);
    const qty = Number(b.qty);
    try {
      if (typeof b.line === 'string' && Number.isInteger(qty) && qty >= 0) await shop.setQty(cookie(req), b.line, qty);
    } catch (e) {
      if (!(e instanceof HttpError)) throw e;
      const loc = await locale(req);
      reply.code(e.statusCode);
      return showCart(req, reply, loc, { text: e.localized(loc.lang), error: true });
    }
    return reply.redirect(at(req, '/boutique/panier'), 303);
  });

  app.get('/boutique/panier/captcha', limit(30), async (_req, reply) => {
    reply.header('cache-control', 'no-store');
    return newChallenge(store, CHECKOUT);
  });

  app.post('/boutique/commander', limit(8), async (req, reply) => {
    const loc = await locale(req);
    const { t, lang } = loc;
    const b = body(req);
    const user = await sessionUser(store, req);
    const refuse = (code: number, message: string) => {
      reply.code(code);
      return wantsJson(req) ? { error: message } : showCart(req, reply, loc, { text: message, error: true });
    };
    // Champ piège rempli : on répond comme si tout allait bien, sans rien enregistrer.
    if (!user && b._site_web) return wantsJson(req) ? { message: t('Commande enregistrée.') } : reply.redirect(at(req, '/boutique'), 303);
    const parsed = zCheckout.safeParse(b);
    if (!parsed.success) return refuse(400, translateIssue(lang, parsed.error.issues[0]!.message));
    const settings = await shop.settings();
    const mustAccept = Boolean(settings.termsUrl || settings.privacyUrl);
    if (mustAccept && !parsed.data.terms) return refuse(400, t('Acceptez les conditions pour passer la commande.'));
    let address = null;
    if (settings.shippingMethods.find((m) => m.id === parsed.data.shipping)?.needsAddress) {
      const read = zAddress.safeParse(b);
      // L'adresse n'est exigée que si la commande a quelque chose à livrer : la règle est vérifiée avec le panier.
      if (read.success) address = read.data;
      else if ((await shop.view(await shop.cartOf(cookie(req)), lang)).needsShipping) return refuse(400, translateIssue(lang, read.error.issues[0]!.message));
    }
    if (!user && !(await checkCaptcha(store, CHECKOUT, b._captcha))) return refuse(400, t('La vérification anti-robot a échoué. Réessayez.'));
    try {
      const { terms, ...input } = parsed.data;
      const { token } = await shop.checkout(cookie(req), { ...input, address, ...(mustAccept && terms && { acceptedTerms: true }), ...(user && { userId: user._id }) }, lang);
      reply.clearCookie(CART_COOKIE, { path: '/' });
      const to = at(req, `/boutique/commande/${token}`);
      return wantsJson(req) ? { redirect: to } : reply.redirect(to, 303);
    } catch (e) {
      if (e instanceof HttpError) return refuse(e.statusCode, e.localized(lang));
      throw e;
    }
  });

  /* ---------- Commande ---------- */
  type ByToken = { Params: { token: string }; Querystring: { retour?: string } };

  async function showOrder(req: FastifyRequest, reply: FastifyReply, order: OrderDoc, token: string, note?: { text: string; error?: boolean }) {
    const { t, second, language } = await locale(req);
    const money = (cents: number) => formatMoney(cents, order.currency, language);
    const settings = localShopSettings(await shop.settings(), second);
    const offline = order.payment.method === 'offline' ? settings.offlineMethods.find((m) => m.id === order.payment.reference) : undefined;
    const path = at(req, `/boutique/commande/${token}`);
    // Le jeton est dans l'adresse : il ne part pas vers d'autres sites.
    reply.header('referrer-policy', 'no-referrer');
    const pending = order.status === 'pending';
    // Le code QR ouvre l'écran de remise, qui exige une connexion : il ne donne aucun droit.
    const qr = order.status !== 'cancelled' && order.status !== 'refunded' && (await shop.tracker())(order).length
      ? await toDataURL(`${env.publicUrl || `${req.protocol}://${req.host}`}/admin/porte/${order._id}`, { margin: 2, width: 240 })
      : '';
    return view(req, reply, t('Commande n° {n}', { n: order.number }), (
      <>
        {note && <Note {...note} />}
        <p><strong>{t(ORDER_STATUS[order.status])}</strong> · <time dateTime={order.createdAt}>{formatDate(order.createdAt.slice(0, 10), language)}</time></p>
        {order.tracking && <p>{t('Numéro de suivi : {tracking}', { tracking: order.tracking })}</p>}
        {qr && (
          <figure>
            <img src={qr} width="240" height="240" alt={t('Code QR de la commande')} />
            <figcaption>{t('Présentez ce code à l’entrée.')}</figcaption>
          </figure>
        )}
        {order.lines.map((l, i) => (
          <div className="ol-cart-line" key={i}>
            <div>
              <p><strong>{l.name}</strong>{l.variantName && ` — ${l.variantName}`}</p>
              {l.answers.map((a, n) => <p className="ol-meta" key={n}>{a.label} : {answerText(t, a.value)}</p>)}
              {l.files.map((f) => <p className="ol-meta" key={f.fileId}>{t('Fichier : {name}', { name: f.name })}</p>)}
              <p>{money(l.unitPrice)} × {l.qty} = {money(l.unitPrice * l.qty)}</p>
            </div>
          </div>
        ))}
        <table className="ol-totals">
          <tbody>
            <tr><td>{t('Sous-total')}</td><td>{money(order.totals.subtotal)}</td></tr>
            {order.totals.discount > 0 && <tr><td>{t('Rabais')}{order.promoCode && ` (${order.promoCode})`}</td><td>-{money(order.totals.discount)}</td></tr>}
            {order.shippingMethod && <tr><td>{order.shippingMethod.label}</td><td>{money(order.totals.shipping)}</td></tr>}
            {order.totals.taxes.map((x) => <tr key={x.name}><td>{x.name} ({x.rate.toLocaleString(language)} %){x.number && <small> {x.number}</small>}</td><td>{money(x.amount)}</td></tr>)}
            <tr><th>{t('Total')}</th><th>{money(order.totals.total)}</th></tr>
          </tbody>
        </table>
        {order.address && <p className="ol-text-pre">{[order.customer.name, order.address.line1, order.address.line2, `${order.address.city} ${order.address.region} ${order.address.postal}`, order.address.country].filter(Boolean).join('\n')}</p>}
        <p>{t('Paiement')} : {order.payment.label}</p>
        {paidAt(order) && <p><a className="ol-button ol-button-outline" href={`${path}/facture.pdf`} rel="nofollow">{t('Télécharger la facture (PDF)')}</a></p>}
        {pending && offline?.instructions && <p className="ol-text-pre">{offline.instructions}</p>}
        {pending && order.payment.method !== 'offline' && <p><a className="ol-button ol-button-solid" href={`${path}/payer`} rel="nofollow">{t('Payer maintenant')}</a></p>}
        {pending && (
          <form className="ol-member" method="post" action={`${path}/annuler`}>
            <button type="submit" className="ol-button ol-button-outline">{t('Annuler la commande')}</button>
          </form>
        )}
        <p><a href={at(req, '/boutique')}>{t('Retour à la boutique')}</a></p>
      </>
    ));
  }

  const load = async (token: string) => {
    const order = await shop.byToken(token);
    if (!order) throw notFound('Commande');
    return order;
  };

  app.get<ByToken>('/boutique/commande/:token', limit(60), async (req, reply) => {
    let order = await load(req.params.token);
    // Au retour du fournisseur, l'état est relu chez lui : le retour seul ne prouve rien.
    if (req.query.retour && order.status === 'pending') {
      await shop.reconcile(order).catch((e: unknown) => req.log.warn(e, 'Paiement non vérifié'));
      order = await load(req.params.token);
    }
    return showOrder(req, reply, order, req.params.token);
  });

  app.get<ByToken>('/boutique/commande/:token/facture.pdf', limit(10), async (req, reply) => {
    const { filename, content, contentType } = await shop.invoice(await load(req.params.token));
    return reply.type(contentType).header('content-disposition', `attachment; filename="${filename}"`).header('cache-control', 'private, no-store').send(content);
  });

  app.get<ByToken>('/boutique/commande/:token/payer', limit(10), async (req, reply) => {
    const order = await load(req.params.token);
    const { t, lang } = await locale(req);
    const path = at(req, `/boutique/commande/${req.params.token}`);
    let url: string | null;
    try {
      url = await shop.payUrl(order, `${env.publicUrl}${path}?retour=1`, `${env.publicUrl}${path}`);
    } catch (e) {
      if (!(e instanceof HttpError)) req.log.warn(e, 'Paiement impossible');
      reply.code(e instanceof HttpError ? e.statusCode : 502);
      return showOrder(req, reply, order, req.params.token, { text: e instanceof HttpError ? e.localized(lang) : t('Le fournisseur de paiement ne répond pas. Réessayez plus tard.'), error: true });
    }
    reply.header('referrer-policy', 'no-referrer');
    return reply.redirect(url ?? path, 302);
  });

  app.post<ByToken>('/boutique/commande/:token/annuler', limit(10), async (req, reply) => {
    const order = await load(req.params.token);
    if (order.status === 'pending') {
      // Un paiement déjà reçu l'emporte sur l'annulation.
      await shop.reconcile(order).catch((e: unknown) => req.log.warn(e, 'Paiement non vérifié'));
      const latest = await load(req.params.token);
      if (latest.status === 'pending') await shop.setStatus(latest, 'cancelled', '');
    }
    return reply.redirect(at(req, `/boutique/commande/${req.params.token}`), 303);
  });

  /* ---------- Avis des fournisseurs ---------- */
  // Traités même sans le Pro : un paiement reçu doit être enregistré.
  void app.register(async (scope) => {
    // La signature de Stripe porte sur le corps tel qu'il a été reçu.
    scope.removeAllContentTypeParsers();
    scope.addContentTypeParser('*', { parseAs: 'buffer' }, (_req, raw, done) => done(null, raw));
    const hook = { config: { rateLimit: { max: 300, timeWindow: '1 minute' } }, bodyLimit: 1024 * 1024 };
    const read = (raw: unknown) => {
      try {
        return JSON.parse(String(raw)) as { type?: string; event_type?: string; data?: { object?: Record<string, unknown> }; resource?: Record<string, any> }; // eslint-disable-line @typescript-eslint/no-explicit-any
      } catch {
        throw new HttpError(400, 'Avis illisible');
      }
    };
    const find = async (id: unknown) => (typeof id === 'string' ? store.orders.findOne({ _id: id }) : null);

    scope.post('/boutique/webhook/stripe', hook, async (req) => {
      const secret = (await shop.keys())?.stripe?.webhookSecret ?? '';
      if (!Buffer.isBuffer(req.body) || !verifyStripeSignature(secret, req.headers['stripe-signature'], req.body)) throw new HttpError(400, 'Signature refusée');
      const event = read(req.body);
      const session = event.data?.object;
      const order = await find(session?.client_reference_id);
      if (order && session) {
        if (event.type === 'checkout.session.completed' || event.type === 'checkout.session.async_payment_succeeded') await shop.apply(order, stripePayment(session), String(session.id));
        // Le virement a échoué : le délai de paiement reprend.
        if (event.type === 'checkout.session.async_payment_failed') await store.orders.updateOne({ _id: order._id, status: 'pending' }, { $set: { expiresAt: Date.now() + PAY_WINDOW } });
      }
      return { received: true };
    });

    scope.post('/boutique/webhook/square', hook, async (req) => {
      const key = (await shop.keys())?.square?.signatureKey ?? '';
      // La signature porte aussi sur l'adresse déclarée chez Square.
      if (!Buffer.isBuffer(req.body) || !verifySquareSignature(key, `${env.publicUrl}/boutique/webhook/square`, req.headers['x-square-hmacsha256-signature'], req.body)) throw new HttpError(400, 'Signature refusée');
      const event = read(req.body);
      const payment = event.data?.object?.payment as Record<string, unknown> | undefined;
      const order = await find(payment?.note);
      if (order && payment && event.type === 'payment.updated') {
        await shop.apply(order, squarePayment(payment));
        // Le paiement a échoué : le délai de paiement reprend.
        if (payment.status === 'FAILED' || payment.status === 'CANCELED') await store.orders.updateOne({ _id: order._id, status: 'pending', expiresAt: 0 }, { $set: { expiresAt: Date.now() + PAY_WINDOW } });
      }
      return { received: true };
    });

    scope.post('/boutique/webhook/paypal', hook, async (req) => {
      const keys = (await shop.keys())?.paypal;
      if (!keys) throw new HttpError(400, 'Signature refusée');
      const event = read(req.body);
      if (!(await paypal(keys, shop.request).verify(req.headers, event))) throw new HttpError(400, 'Signature refusée');
      const resource = event.resource ?? {};
      if (event.event_type === 'CHECKOUT.ORDER.APPROVED') {
        const order = await find(resource.purchase_units?.[0]?.custom_id);
        if (order) await shop.reconcile(order, String(resource.id));
      }
      if (event.event_type === 'PAYMENT.CAPTURE.COMPLETED') {
        const order = await find(resource.custom_id);
        if (order) await shop.apply(order, { state: 'paid', amount: centsOf(resource.amount?.value), currency: resource.amount?.currency_code, captureId: String(resource.id) });
      }
      return { received: true };
    });
  });
}
