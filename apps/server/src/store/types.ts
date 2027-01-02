import type { Readable, Writable } from 'node:stream';
import type { AiConfigInput, AiEntry, AiProviderKind, Comment, Order, Product, Promo, ShopSettings, Mailing, Activity, Registration, Lang, MediaFolder, BlockTemplate, Category, ContentType, DataSource, Entry, Form, Menu, Page, Poll, Post, Role, Settings, Template, Theme, UserStatus } from '@ologic/shared';

/*
 * Accès aux données, commun aux trois modes (MongoDB, fichiers et SQLite). Seules les opérations dont le CMS se sert sont
 * décrites ici, avec le sens qu'elles ont dans MongoDB : toute opération ajoutée doit exister dans les trois.
 */

export interface UserDoc { _id: string; name: string; email: string; phone?: string; roles: Role[]; passwordHash: string; createdAt: string; lastLoginAt: string | null; totp?: TotpState | null;
  /** Langue de l'administration choisie par la personne. */
  language?: Lang;
  /** Absent : actif. */
  status?: UserStatus;
  /** Empreinte du lien envoyé par courriel pour choisir un mot de passe. */
  token?: { hash: string; expiresAt: string } | null;
  /** Même chose pour un compte d'administration : à part, pour qu'un lien ne serve pas à l'autre parcours. */
  adminReset?: { hash: string; expiresAt: string } | null;
  /** Invitation en attente : le mot de passe reste à choisir. Un mot de passe temporaire n'ouvre pas de session. */
  invite?: { expiresAt: string } | null }
/** Double authentification : `lastStep` est le dernier intervalle utilisé, `recovery` les empreintes des codes de secours restants. */
export interface TotpState { secret: string; lastStep: number; recovery: string[] }
export interface SessionDoc { _id: string; userId: string; expiresAt: Date }
/** Ce qu'une version d'article permet de reprendre : ses textes et ses blocs, pas son adresse ni ses dates. */
export type PostContent = Pick<Post, 'title' | 'excerpt' | 'cover' | 'layout' | 'html'>;
/** Version publiée d'une page ou d'un article; `pageId` désigne l'une ou l'autre. */
export interface RevisionDoc { _id: string; pageId: string; content: Page['draft'] | PostContent; publishedAt: string; by: string }
/** Page ou article supprimé, gardé le temps de pouvoir le restaurer. `_id` : « collection:identifiant ». */
export type TrashDoc = { _id: string; deletedAt: string; by: string } & ({ collection: 'pages'; doc: Page } | { collection: 'posts'; doc: Post });
export interface SubmissionDoc { _id: string; formId: string; values: Record<string, unknown>; page: string; createdAt: string }

/** Vote d'un sondage. Pour un membre, `_id` est une empreinte du sondage et du compte : un seul vote, sans dire de qui. */
export interface PollVoteDoc { _id: string; pollId: string; values: Record<string, unknown>; createdAt: string }

/**
 * `token` et `reminderToken` : empreintes des liens d'annulation envoyés par courriel; `lang` : langue des courriels.
 * `confirmedAt` : montée de la liste d'attente. `remindedFor` : date de l'activité dont le rappel est parti.
 * `reminderRetry` : essais ratés du rappel de cette date.
 */
export type RegistrationDoc = Registration & { token?: string; reminderToken?: string; confirmedAt?: string; remindedFor?: string; reminderRetry?: { date: string; count: number; at: string }; lang: Lang };

/**
 * Abonnement à l'infolettre (`_id` : courriel). `token` : empreinte du lien de confirmation, envoyé à `sentAt`.
 * Reste `pending`, donc sans envoi, jusqu'à la confirmation.
 */
export interface SubscriberDoc { _id: string; lang: Lang; status: 'pending' | 'active'; token?: string; sentAt: string; confirmedAt?: string; createdAt: string }

/** Envoi groupé avec sa liste d'adresses, figée à sa création. */
export type MailingDoc = Omit<Mailing, 'total'> & { recipients: { email: string; lang: Lang }[] };

/** Commande avec les empreintes de ses liens de suivi et ce qu'elle retient du stock et des codes promo. */
export type OrderDoc = Order & { tokens: string[]; lang: Lang; expiresAt?: number; reserved: { stock: { key: string; qty: number }[]; promo?: string } | null; /** Change à chaque remise : deux portes à la fois ne s'écrasent pas. */ handoutRev?: number };
export interface CartFile { requestId: string; fileId: string; name: string; type: string; size: number }
export interface CartLine { id: string; productId: string; variantId: string; qty: number; answers: Record<string, string | string[] | boolean>; files: CartFile[]; /** Montant choisi pour un don, en cents. */ amount?: number }
/** Panier d'un visiteur : `_id` est l'empreinte de son témoin, `expiresAt` en millisecondes. */
export interface CartDoc { _id: string; lines: CartLine[]; promo: string; expiresAt: number }
/** Quantité disponible d'un produit ou d'une variante (`stockKey`). */
export interface StockDoc { _id: string; quantity: number }
/** Clés des fournisseurs de paiement : jamais exportées ni montrées. */
export interface PayDoc { _id: 'pay'; stripe?: { secretKey: string; webhookSecret: string }; paypal?: { clientId: string; secret: string; webhookId: string; sandbox: boolean }; square?: { accessToken: string; signatureKey: string; locationId: string; sandbox: boolean } }
export type ShopSettingsDoc = ShopSettings & { _id: string };

/** Défi anti-robot en attente de réponse; `expiresAt` en millisecondes. */
export interface CaptchaDoc { _id: string; formId: string; expiresAt: number }

/** Ancienne adresse (`_id`) : `ref` suit le contenu déplacé, `to` est une destination saisie. */
export interface RedirectDoc { _id: string; ref?: { collection: 'pages' | 'posts' | 'categories'; id: string }; to?: string; createdAt: string }
/** Adresse demandée et introuvable (`_id`). */
export interface MissingDoc { _id: string; count: number; lastAt: string; referrer?: string }
/** Compteur d'un jour : `page` par adresse, `source` par site de provenance, `visits` sans clé. */
export interface StatDoc { _id: string; day: string; kind: 'page' | 'source' | 'visits'; key: string; views: number }

/** Configuration d'IA d'un utilisateur; `apiKey` est chiffrée. */
export type AiConfigDoc = Omit<AiConfigInput, 'apiKey'> & { _id: string; userId: string; apiKey: string; createdAt: string };
/** Jetons d'une personne sur une configuration pendant un mois : `_id` = « configuration:personne:AAAA-MM ». */
export interface AiUsageDoc { _id: string; configId: string; userId: string; month: string; tokens: number; requests: number }
/** Action proposée par l'IA; `stamp` est l'état de la cible au moment de la proposition. */
export interface AiCall { id: string; name: string; input: unknown; stamp?: string | number }
/**
 * Conversation privée. `messages` est l'historique au format du fournisseur, seulement complété, jamais modifié;
 * `entries` est ce que la personne voit. `created` : contenus créés ici, modifiables sans confirmation.
 */
export interface AiChatDoc {
  _id: string; userId: string; configId: string; provider: AiProviderKind; model: string; title: string; system: string;
  messages: unknown[]; entries: AiEntry[]; created: string[];
  pending: { calls: AiCall[]; results: { id: string; content: string; isError: boolean }[] } | null;
  createdAt: string; updatedAt: string;
}

export type Doc = Record<string, unknown>;
export type Filter = Record<string, unknown>;
export type Sort = Record<string, 1 | -1>;
export interface FindOptions { projection?: Record<string, 0 | 1>; maxTimeMS?: number }
/** `$set`, `$setOnInsert` et `$inc` portent sur des champs de premier niveau. */
export interface Update<T> { $set?: Partial<T>; $setOnInsert?: Partial<T>; $inc?: Record<string, number> }

export interface Cursor<T> extends AsyncIterable<T> {
  sort(sort: Sort): Cursor<T>;
  skip(n: number): Cursor<T>;
  limit(n: number): Cursor<T>;
  collation(collation: { locale: string }): Cursor<T>;
  toArray(): Promise<T[]>;
  hasNext(): Promise<boolean>;
}

export interface Collection<T extends object = Doc> {
  find(filter?: Filter, options?: FindOptions): Cursor<T>;
  findOne(filter?: Filter, options?: FindOptions): Promise<T | null>;
  insertOne(doc: T): Promise<unknown>;
  replaceOne(filter: Filter, doc: T, options?: { upsert?: boolean }): Promise<{ matchedCount: number }>;
  updateOne(filter: Filter, update: Update<T>, options?: { upsert?: boolean }): Promise<unknown>;
  findOneAndUpdate(filter: Filter, update: Update<T>, options: { returnDocument: 'after' }): Promise<T | null>;
  deleteOne(filter: Filter): Promise<{ deletedCount: number }>;
  deleteMany(filter: Filter): Promise<{ deletedCount: number }>;
  countDocuments(filter?: Filter, options?: { limit?: number; maxTimeMS?: number }): Promise<number>;
  estimatedDocumentCount(): Promise<number>;
}

export interface StoredFile { _id: string; filename: string; length: number; uploadDate: Date; metadata?: Doc }

/** Fichiers binaires (images et sauvegardes). */
export interface Bucket {
  find(filter?: Filter): Cursor<StoredFile>;
  openUploadStreamWithId(id: string, filename: string, options?: { metadata?: Doc }): Writable;
  openDownloadStream(id: string): Readable;
  delete(id: string): Promise<void>;
  /** Change le contenu d'un fichier, qui garde son identifiant, son nom et sa date; sans `metadata`, les siennes aussi. */
  replace(id: string, content: Buffer, metadata?: Doc): Promise<void>;
  /** Change le nom ou les métadonnées d'un fichier, sans toucher à son contenu. */
  update(id: string, changes: { filename?: string; metadata?: Doc }): Promise<void>;
  /** Sert à la migration, qui doit conserver l'ordre des fichiers. */
  setUploadDate(id: string, date: Date): Promise<void>;
}

/** `shopFiles` : fichiers joints par les clients de la boutique, jamais publics. */
export const BUCKETS = ['media', 'backups', 'shopFiles'] as const;
/** Fichiers recalculables (variantes d'images) : ni migrés ni sauvegardés. */
export const CACHE_BUCKET = 'variants';

export interface Store {
  kind: 'mongo' | 'files' | 'sqlite';
  /** Description de l'emplacement des données, pour le journal de démarrage. */
  location: string;
  collection<T extends object = Doc>(name: string): Collection<T>;
  listCollections(): Promise<string[]>;
  close(): Promise<void>;
  settings: Collection<Settings>;
  pages: Collection<Page>;
  posts: Collection<Post>;
  themes: Collection<Theme>;
  templates: Collection<Template>;
  blockTemplates: Collection<BlockTemplate>;
  menus: Collection<Menu>;
  categories: Collection<Category>;
  forms: Collection<Form>;
  submissions: Collection<SubmissionDoc>;
  captchas: Collection<CaptchaDoc>;
  polls: Collection<Poll>;
  pollVotes: Collection<PollVoteDoc>;
  comments: Collection<Comment>;
  activities: Collection<Activity>;
  registrations: Collection<RegistrationDoc>;
  mailings: Collection<MailingDoc>;
  subscribers: Collection<SubscriberDoc>;
  contentTypes: Collection<ContentType>;
  entries: Collection<Entry>;
  dataSources: Collection<DataSource>;
  revisions: Collection<RevisionDoc>;
  trash: Collection<TrashDoc>;
  redirects: Collection<RedirectDoc>;
  missing: Collection<MissingDoc>;
  stats: Collection<StatDoc>;
  users: Collection<UserDoc>;
  sessions: Collection<SessionDoc>;
  media: Bucket;
  mediaFolders: Collection<MediaFolder>;
  backups: Bucket;
  variants: Bucket;
  shopFiles: Bucket;
  products: Collection<Product>;
  promos: Collection<Promo>;
  orders: Collection<OrderDoc>;
  carts: Collection<CartDoc>;
  shopStock: Collection<StockDoc>;
  shopSettings: Collection<ShopSettingsDoc>;
  shopPay: Collection<PayDoc>;
  aiConfigs: Collection<AiConfigDoc>;
  aiUsage: Collection<AiUsageDoc>;
  aiChats: Collection<AiChatDoc>;
}

type Core = Pick<Store, 'kind' | 'location' | 'collection' | 'listCollections' | 'close' | 'media' | 'backups' | 'variants' | 'shopFiles'>;

export function withCollections(core: Core): Store {
  return {
    ...core,
    settings: core.collection('settings'),
    mediaFolders: core.collection('mediaFolders'),
    pages: core.collection('pages'),
    posts: core.collection('posts'),
    themes: core.collection('themes'),
    templates: core.collection('templates'),
    blockTemplates: core.collection('blockTemplates'),
    menus: core.collection('menus'),
    categories: core.collection('categories'),
    forms: core.collection('forms'),
    submissions: core.collection('submissions'),
    captchas: core.collection('captchas'),
    polls: core.collection('polls'),
    pollVotes: core.collection('pollVotes'),
    comments: core.collection('comments'),
    activities: core.collection('activities'),
    registrations: core.collection('registrations'),
    mailings: core.collection('mailings'),
    subscribers: core.collection('subscribers'),
    contentTypes: core.collection('contentTypes'),
    entries: core.collection('entries'),
    dataSources: core.collection('dataSources'),
    revisions: core.collection('revisions'),
    trash: core.collection('trash'),
    redirects: core.collection('redirects'),
    missing: core.collection('missing'),
    stats: core.collection('stats'),
    users: core.collection('users'),
    sessions: core.collection('sessions'),
    products: core.collection('products'),
    promos: core.collection('promos'),
    orders: core.collection('orders'),
    carts: core.collection('carts'),
    shopStock: core.collection('shopStock'),
    shopSettings: core.collection('shopSettings'),
    shopPay: core.collection('shopPay'),
    aiConfigs: core.collection('aiConfigs'),
    aiUsage: core.collection('aiUsage'),
    aiChats: core.collection('aiChats'),
  };
}
