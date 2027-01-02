// Boutique : produits, réglages, codes promo, commandes et calcul des montants. Tous les montants sont en cents entiers.
import { z } from 'zod';
import { LANGS, msg, type Lang, type Msg } from './i18n';
import { zId, zImage, zStamps } from './schema/common';
import { zFormFields, zFieldTexts, type FieldValues } from './schema/documents';

export const MAX_PRICE = 100_000_000;
export const zCents = z.number('Montant invalide').int('Montant invalide').min(0, 'Montant invalide').max(MAX_PRICE, 'Montant trop élevé');
const zDay = z.union([z.literal(''), z.iso.date('Date invalide')]).default('');
/** Adresse d'une page du site (`/conditions`) ou adresse complète. */
const zLink = z.string().trim().max(500).regex(/^(?:$|https?:\/\/\S+$|\/(?!\/)\S*$)/, 'Adresse invalide').default('');
const unique = <V>(list: V[], key: (v: V) => string) => new Set(list.map(key)).size === list.length;

/* ---------- Produits ---------- */
export const zProductVariant = z.object({
  id: zId,
  name: z.string().trim().min(1, 'Nom de variante requis').max(120),
  price: zCents,
  /** Coûtant, pour les rapports; 0 : non saisi. */
  cost: zCents.default(0),
  sku: z.string().trim().max(80).default(''),
  trackStock: z.boolean().default(false),
});
export type ProductVariant = z.infer<typeof zProductVariant>;

/** Fichier demandé au client (logo à imprimer, photo à graver). */
export const zFileRequest = z.object({
  id: zId,
  label: z.string().trim().min(1, 'Libellé requis').max(200),
  required: z.boolean().default(false),
  help: z.string().max(300).default(''),
});
export type FileRequest = z.infer<typeof zFileRequest>;

export const zProduct = z.object({
  _id: zId,
  name: z.string().trim().min(1, 'Nom requis').max(200),
  /** Un don n'a pas de prix : la personne choisit son montant. */
  kind: z.enum(['article', 'don']).default('article'),
  donation: z
    .object({
      /** Montants proposés en un clic; la personne peut toujours en saisir un autre. */
      amounts: z.array(zCents.min(1, 'Montant invalide')).max(6).default([]),
      min: zCents.min(1, 'Montant invalide').default(100),
    })
    .prefault({}),
  slug: z.string().max(200).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Adresse invalide'),
  description: z.string().max(10000).default(''),
  images: z.array(zImage).max(12).default([]).transform((list) => list.filter(Boolean)),
  category: z.string().trim().max(80).default(''),
  /** Prix du produit sans variante; avec des variantes, chacune a le sien. */
  price: zCents.default(0),
  /** Coûtant du produit sans variante; 0 : non saisi. Jamais montré au public. */
  cost: zCents.default(0),
  /** Stock suivi du produit sans variante. */
  trackStock: z.boolean().default(false),
  variants: z.array(zProductVariant).max(50).default([]).refine((l) => unique(l, (v) => v.id), 'Deux variantes ont le même identifiant'),
  taxable: z.boolean().default(true),
  /** Faux : rien à livrer (service, billet). */
  shippable: z.boolean().default(true),
  /** Remis en main propre (billet, ramassage) : la remise est notée à la porte. */
  handout: z.boolean().default(false),
  /** Champs de personnalisation à saisir à la commande. */
  fields: zFormFields(30),
  fileRequests: z.array(zFileRequest).max(5).default([]).refine((l) => unique(l, (f) => f.id), 'Deux fichiers demandés ont le même identifiant'),
  status: z.enum(['draft', 'published']).default('draft'),
  translations: z
    .partialRecord(
      z.enum(LANGS),
      z.object({
        name: z.string().max(200).default(''),
        description: z.string().max(10000).default(''),
        category: z.string().max(80).default(''),
        variants: z.record(z.string(), z.string().max(120)).default({}),
        fields: zFieldTexts,
        files: z.record(z.string(), z.object({ label: z.string().max(200).default(''), help: z.string().max(300).default('') })).default({}),
      }),
    )
    .optional(),
  ...zStamps,
});
export type Product = z.infer<typeof zProduct>;

/** Identifiant du stock d'un produit ou d'une de ses variantes; `_` est absent des identifiants. */
export const stockKey = (productId: string, variantId = '') => `${productId}_${variantId || 'base'}`;

/** Le prix le plus bas, et s'il y en a plusieurs. */
export function priceRange(p: Pick<Product, 'price' | 'variants'>): { from: number; varies: boolean } {
  const prices = p.variants.length ? p.variants.map((v) => v.price) : [p.price];
  const from = Math.min(...prices);
  return { from, varies: prices.some((x) => x !== from) };
}

export function localProduct(product: Product, lang: Lang | null): Product {
  const own = lang ? product.translations?.[lang] : undefined;
  if (!own) return product;
  return {
    ...product,
    name: own.name || product.name,
    description: own.description || product.description,
    category: own.category || product.category,
    variants: product.variants.map((v) => ({ ...v, name: own.variants[v.id] || v.name })),
    fields: product.fields.map((f) => {
      const t = own.fields[f.id];
      return t ? { ...f, label: t.label || f.label, placeholder: t.placeholder || f.placeholder, help: t.help || f.help, optionLabels: f.options.map((o, i) => t.options[i] || o) } : f;
    }),
    fileRequests: product.fileRequests.map((f) => ({ ...f, label: own.files[f.id]?.label || f.label, help: own.files[f.id]?.help || f.help })),
  };
}

/* ---------- Réglages ---------- */
export const CURRENCIES = ['CAD', 'USD', 'EUR', 'GBP', 'CHF'] as const;

export const zShippingMethod = z.object({
  id: zId,
  label: z.string().trim().min(1, 'Nom du mode de livraison requis').max(120),
  price: zCents,
  /** Faux : ramassage, aucune adresse demandée. */
  needsAddress: z.boolean().default(true),
});
export type ShippingMethod = z.infer<typeof zShippingMethod>;

export const zTax = z.object({
  id: zId,
  name: z.string().trim().min(1, 'Nom de la taxe requis').max(60),
  /** En pourcentage : 9.975 pour la TVQ. */
  rate: z.number('Taux invalide').min(0, 'Taux invalide').max(100, 'Taux invalide'),
  number: z.string().trim().max(60).default(''),
  onShipping: z.boolean().default(true),
});
export type Tax = z.infer<typeof zTax>;

export const zOfflineMethod = z.object({
  id: zId,
  label: z.string().trim().min(1, 'Nom du mode de paiement requis').max(120),
  instructions: z.string().max(2000).default(''),
});
export type OfflineMethod = z.infer<typeof zOfflineMethod>;

/** L'entreprise qui vend, imprimée sur les factures et les rapports. */
export const zBusiness = z.object({
  /** Vide : nom du site. */
  name: z.string().trim().max(200).default(''),
  address: z.string().trim().max(500).default(''),
  phone: z.string().trim().max(60).default(''),
  email: z.union([z.literal(''), z.string().trim().pipe(z.email('Adresse courriel invalide'))]).default(''),
  website: z.string().trim().max(200).default(''),
  logo: zImage.default(''),
  /** Numéro d'entreprise (NEQ, SIRET…). */
  registration: z.string().trim().max(100).default(''),
  /** Au bas de la facture. */
  note: z.string().trim().max(1000).default(''),
});
export type Business = z.infer<typeof zBusiness>;

/** Présentations du catalogue. */
export const SHOP_LAYOUTS = { grid: msg('Cartes'), list: msg('Liste') } as const;
export type ShopLayout = keyof typeof SHOP_LAYOUTS;
/** Nombres de produits par page proposés aux visiteurs. */
export const PER_PAGE_CHOICES = [12, 24, 48, 96];

export const zShopSettings = z.object({
  /** Titre de la page /boutique; vide : « Boutique ». */
  title: z.string().trim().max(120).default(''),
  /** Message affiché sous le titre, en texte simple. */
  message: z.string().trim().max(2000).default(''),
  layout: z.enum(['grid', 'list']).default('grid'),
  perPage: z.number('Nombre invalide').int('Nombre invalide').min(1, 'Nombre invalide').max(100, 'Nombre invalide').default(24),
  columns: z.number().int().min(1).max(6).default(3),
  /** Les visiteurs changent eux-mêmes la présentation et le nombre par page. */
  visitorChoice: z.boolean().default(true),
  currency: z.enum(CURRENCIES).default('CAD'),
  shippingMethods: z.array(zShippingMethod).max(20).default([]),
  /** 0 : jamais gratuite. */
  freeShippingFrom: zCents.default(0),
  taxes: z.array(zTax).max(5).default([]),
  offlineMethods: z.array(zOfflineMethod).max(6).default([]),
  notifyEmail: z.union([z.literal(''), z.string().trim().pipe(z.email('Adresse courriel invalide'))]).default(''),
  business: zBusiness.prefault({}),
  /** Pages à accepter avant de commander; vides : aucune case à cocher. */
  termsUrl: zLink,
  privacyUrl: zLink,
  /** Dernier enregistrement : refuse d'écraser ce qu'une autre personne a changé entre-temps. */
  updatedAt: z.string().max(40).optional(),
  translations: z
    .partialRecord(
      z.enum(LANGS),
      z.object({
        title: z.string().max(120).default(''),
        message: z.string().max(2000).default(''),
        shipping: z.record(z.string(), z.string().max(120)).default({}),
        offline: z.record(z.string(), z.object({ label: z.string().max(120).default(''), instructions: z.string().max(2000).default('') })).default({}),
      }),
    )
    .optional(),
});
export type ShopSettings = z.infer<typeof zShopSettings>;

export function localShopSettings(settings: ShopSettings, lang: Lang | null): ShopSettings {
  const own = lang ? settings.translations?.[lang] : undefined;
  if (!own) return settings;
  return {
    ...settings,
    title: own.title || settings.title,
    message: own.message || settings.message,
    shippingMethods: settings.shippingMethods.map((m) => ({ ...m, label: own.shipping[m.id] || m.label })),
    offlineMethods: settings.offlineMethods.map((m) => ({ ...m, label: own.offline[m.id]?.label || m.label, instructions: own.offline[m.id]?.instructions || m.instructions })),
  };
}

/** Ce que l'administration reçoit des fournisseurs de paiement : jamais un secret. */
export interface PaySettings {
  stripe: { configured: boolean; test: boolean; webhook: boolean };
  paypal: { configured: boolean; clientId: string; sandbox: boolean; webhookId: string };
  square: { configured: boolean; sandbox: boolean; webhook: boolean; locationId: string };
  /** Sans PUBLIC_URL, les paiements en ligne restent désactivés. */
  publicUrl: string;
}

/* ---------- Codes promo ---------- */
export const zPromo = z
  .object({
    _id: zId,
    code: z.string().trim().toUpperCase().regex(/^[A-Z0-9_-]{2,40}$/, 'Code invalide : lettres, chiffres, - et _'),
    type: z.enum(['percent', 'amount']).default('percent'),
    /** Pourcentage, ou montant en cents. */
    value: z.number().int('Montant invalide').min(1, 'Montant invalide').max(MAX_PRICE, 'Montant trop élevé'),
    startDate: zDay,
    endDate: zDay,
    /** 0 : sans limite. */
    maxUses: z.number().int().min(0).max(1_000_000).default(0),
    uses: z.number().int().min(0).default(0),
    minSubtotal: zCents.default(0),
    active: z.boolean().default(true),
    ...zStamps,
  })
  .refine((p) => p.type !== 'percent' || p.value <= 100, { message: 'Un pourcentage ne dépasse pas 100', path: ['value'] })
  .refine((p) => !p.startDate || !p.endDate || p.startDate <= p.endDate, { message: 'La fin doit suivre le début', path: ['endDate'] });
export type Promo = z.infer<typeof zPromo>;

/** Pourquoi ce code ne s'applique pas, ou `null` s'il s'applique. */
export function promoProblem(p: Promo, subtotal: number, today: string): Msg | null {
  if (!p.active || (p.startDate && today < p.startDate)) return msg('Ce code promo n’est pas valide.');
  if (p.endDate && today > p.endDate) return msg('Ce code promo est expiré.');
  if (p.maxUses && p.uses >= p.maxUses) return msg('Ce code promo a atteint son nombre d’utilisations.');
  if (subtotal < p.minSubtotal) return msg('Le montant de la commande est trop bas pour ce code promo.');
  return null;
}

/* ---------- Calcul ---------- */
export interface PricedLine { unitPrice: number; qty: number; taxable: boolean; shippable: boolean; /** Montant libre : ni rabais, ni effet sur la livraison gratuite. */ donation?: boolean }
export interface TaxAmount { name: string; rate: number; number: string; amount: number }
export interface Totals { subtotal: number; discount: number; shipping: number; taxes: TaxAmount[]; total: number }

/** Ce sur quoi portent les codes promo et la livraison gratuite : tout sauf les dons. */
export const promoBase = (lines: PricedLine[]) => lines.reduce((total, l) => total + (l.donation ? 0 : l.unitPrice * l.qty), 0);

/**
 * Rabais, livraison puis taxes, chacune arrondie sur son total. Le rabais est réparti entre les articles taxables et les
 * autres; la livraison gratuite se juge sur le montant après rabais.
 */
export function priceOrder(
  lines: PricedLine[],
  { promo, shipping: method = 0, freeShippingFrom = 0, taxes = [] }: { promo?: Pick<Promo, 'type' | 'value'> | null; shipping?: number; freeShippingFrom?: number; taxes?: Tax[] } = {},
): Totals {
  const sum = (list: PricedLine[]) => list.reduce((total, l) => total + l.unitPrice * l.qty, 0);
  const subtotal = sum(lines);
  const eligible = promoBase(lines);
  const discount = !promo ? 0 : Math.min(eligible, promo.type === 'percent' ? Math.round((eligible * promo.value) / 100) : promo.value);
  const free = freeShippingFrom > 0 && eligible - discount >= freeShippingFrom;
  const shipping = lines.some((l) => l.shippable) && !free ? method : 0;
  const taxableSubtotal = sum(lines.filter((l) => l.taxable));
  const taxable = eligible ? taxableSubtotal - Math.round((discount * taxableSubtotal) / eligible) : taxableSubtotal;
  const amounts = taxes.map(({ name, rate, number, onShipping }) => ({ name, rate, number, amount: Math.round(((taxable + (onShipping ? shipping : 0)) * rate) / 100) }));
  return { subtotal, discount, shipping, taxes: amounts, total: subtotal - discount + shipping + amounts.reduce((t, x) => t + x.amount, 0) };
}

export const formatMoney = (cents: number, currency: string, lang: string) =>
  new Intl.NumberFormat(lang.startsWith('en') ? 'en-CA' : 'fr-CA', { style: 'currency', currency }).format(cents / 100);

/* ---------- Commandes ---------- */
export const ORDER_STATUS = {
  pending: msg('En attente de paiement'),
  paid: msg('Payée'),
  ready: msg('Prête'),
  shipped: msg('Expédiée'),
  done: msg('Terminée'),
  cancelled: msg('Annulée'),
  refunded: msg('Remboursée'),
} as const;
export type OrderStatus = keyof typeof ORDER_STATUS;
/** Changements permis à la main. Une commande annulée peut encore avoir été payée. */
export const ORDER_NEXT: Record<OrderStatus, OrderStatus[]> = {
  pending: ['paid', 'cancelled'],
  paid: ['ready', 'shipped', 'done', 'refunded'],
  ready: ['shipped', 'done', 'refunded'],
  shipped: ['done', 'refunded'],
  done: ['refunded'],
  cancelled: ['paid'],
  refunded: [],
};

export const zAddress = z.object({
  line1: z.string().trim().min(1, 'Adresse requise').max(200),
  line2: z.string().trim().max(200).default(''),
  city: z.string().trim().min(1, 'Ville requise').max(100),
  region: z.string().trim().max(100).default(''),
  postal: z.string().trim().min(1, 'Code postal requis').max(20),
  country: z.string().trim().min(1, 'Pays requis').max(80),
});
export type Address = z.infer<typeof zAddress>;

export interface OrderFile { fileId: string; label: string; name: string; type: string; size: number }
export interface OrderLine extends PricedLine {
  productId: string;
  variantId: string;
  name: string;
  variantName: string;
  sku: string;
  answers: { label: string; value: FieldValues[string] }[];
  files: OrderFile[];
  /** Coûtant unitaire au moment de la commande; absent s'il n'était pas saisi. */
  cost?: number;
  /** Remise à suivre, d'après le produit au moment de la commande. */
  handout?: boolean;
  /** Quantité déjà remise. */
  delivered?: number;
}
export type PayMethod = 'stripe' | 'paypal' | 'square' | 'offline';
/** Commande vue par l'administration, sans les empreintes de ses liens. */
export interface Order {
  /** Date à laquelle les conditions ont été acceptées, s'il y en avait. */
  termsAcceptedAt?: string;
  _id: string;
  number: number;
  status: OrderStatus;
  customer: { name: string; email: string; phone?: string };
  userId?: string;
  address: Address | null;
  shippingMethod: ShippingMethod | null;
  lines: OrderLine[];
  totals: Totals;
  currency: string;
  promoCode: string;
  note: string;
  payment: { method: PayMethod; label: string; reference?: string; captureId?: string };
  tracking: string;
  /** Payée après son annulation : le stock n'a pas pu être réservé de nouveau. */
  stockWarning?: boolean;
  /** Paiements en ligne reçus alors que la commande était déjà payée : à rembourser chez le fournisseur. */
  extraPayments?: { at: string; captureId: string; amount: number; currency: string }[];
  history: { at: string; status: OrderStatus; by: string }[];
  /** Remises à la porte; `qty` négative : remise annulée. */
  handouts?: Handout[];
  createdAt: string;
}

/* ---------- Remise à la porte ---------- */
export interface Handout { at: string; by: string; line: number; qty: number }
/** `index` : rang de la ligne dans la commande. */
export interface HandoutLine { index: number; productId: string; name: string; variantName: string; qty: number; delivered: number; answers: OrderLine['answers'] }
/** Ce que voit la personne à la porte : ni adresse ni articles sans remise. */
export interface HandoutOrder {
  _id: string;
  number: number;
  status: OrderStatus;
  customer: { name: string; email: string };
  total: number;
  currency: string;
  lines: HandoutLine[];
  log: Handout[];
}

/* ---------- Rapports de vente ---------- */
export type ReportGroup = 'day' | 'month';
/** Montants en cents; le profit ne porte que sur les articles dont le coûtant est connu. */
export interface ReportAmounts {
  /** Articles, après rabais; sans taxes ni livraison. */
  sales: number;
  cost: number;
  profit: number;
}
export interface SalesSummary extends ReportAmounts {
  orders: number;
  subtotal: number;
  discount: number;
  shipping: number;
  taxes: { name: string; rate: number; amount: number }[];
  total: number;
  /** Dons, compris dans `sales`. */
  donations: number;
  /** Ventes comprises dans `sales` sans aucun coûtant : absentes du profit. */
  unknownSales: number;
  /** Coûtant repris du produit actuel, la commande n'en ayant pas. */
  estimatedCost: number;
}
export interface ProductSales extends ReportAmounts {
  name: string;
  quantity: number;
  unknownSales: number;
  estimated: boolean;
}
export interface PeriodSales extends ReportAmounts { period: string; orders: number; total: number }
export interface PaymentSales { label: string; orders: number; total: number }
export interface CurrencyReport {
  currency: string;
  summary: SalesSummary;
  products: ProductSales[];
  periods: PeriodSales[];
  payments: PaymentSales[];
}
/** Filtres actifs, par leur libellé. Avec `product` ou `category`, seuls ces articles comptent : ni taxes, ni livraison, ni total encaissé. */
export interface ReportFilters { product?: string; category?: string; payment?: string }
export interface SalesReport { from: string; to: string; group: ReportGroup; filters: ReportFilters; currencies: CurrencyReport[] }
/** Choix offerts par les filtres du rapport. */
export interface ReportChoices { products: { value: string; label: string }[]; categories: string[]; payments: string[] }
