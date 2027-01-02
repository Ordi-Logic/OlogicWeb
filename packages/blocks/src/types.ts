import type { ReactNode } from 'react';
import type { z } from 'zod';
import type { Activity, Block, BlockTemplate, Category, Form, FormField, Lang, Menu, Poll, PollState, RegistrationStatus } from '@ologic/shared';

export type BlockFieldKind =
  | { kind: 'text' | 'textarea' | 'richtext' | 'toggle' | 'image' | 'link' | 'menu' | 'form' | 'poll' | 'color' | 'category' | 'date' | 'activity' | 'activityCategory' }
  | { kind: 'number'; min: number; max: number }
  | { kind: 'select'; options: { value: string; label: string }[] }
  | { kind: 'images' }
  /** Liste d'éléments saisis à la main; `empty` sert de valeur à un nouvel élément. */
  | { kind: 'items'; itemLabel: string; fields: ItemField[]; empty: Record<string, string>; idKey?: string };
export type ItemField = { key: string; label: string } & (
  | { kind: 'text' | 'textarea' | 'richtext' | 'image' | 'link' | 'file' | 'date' | 'time' }
  | { kind: 'select'; options: { value: string; label: string }[] }
);
export type BlockField = BlockFieldKind & {
  key: string;
  label: string;
  help?: string;
  /** Affiche le champ seulement si une autre propriété a cette valeur. */
  when?: { key: string; is: unknown };
};

/** `kind` détermine le nettoyage appliqué par le serveur aux valeurs liées. */
export interface BindableProp {
  key: string;
  label: string;
  kind: 'text' | 'html' | 'link' | 'image';
}

/** `href`, `translationId` et `untranslated` ne servent que dans la seconde langue. */
export interface PageRef { _id: string; title: string; slug: string; isHome: boolean; href?: string; translationId?: string; untranslated?: boolean }
export interface PostSummary { _id: string; title: string; slug: string; excerpt: string; cover: string; categories: string[]; publishedAt: string | null }
export type CategoryRef = Pick<Category, '_id' | 'name' | 'slug' | 'parentId' | 'description'>;
/**
 * Activité, pour les blocs Agenda, Activité et Compte à rebours. `signup` : inscriptions acceptées aujourd'hui.
 * `category` est la valeur saisie, pour filtrer; `categoryLabel` sa traduction, pour l'affichage.
 */
export type ActivitySummary = Pick<Activity, '_id' | 'title' | 'date' | 'endDate' | 'time' | 'place' | 'description' | 'access' | 'category' | 'deadline'> & {
  endTime?: string;
  categoryLabel: string;
  signup: boolean;
  /** Des inscriptions étaient offertes, mais leur dernier jour est passé. */
  expired: boolean;
  full: boolean;
  /** Places restantes; null : illimitées. Connues seulement quand les inscriptions sont ouvertes. */
  places: number | null;
};
/** Formulaire d'inscription d'une activité, tel que la personne courante le voit. */
export interface SignupState {
  fields: FormField[];
  maxPersons: number;
  capacity: number;
  /** Inscription de la personne connectée. */
  mine?: { status: RegistrationStatus; persons: number };
  /** Nom et téléphone du compte connecté, proposés dans le formulaire. */
  name?: string;
  phone?: string;
}
/** Produit publié, pour le bloc et le catalogue. */
export interface ProductSummary { _id: string; name: string; slug: string; image: string; category: string; price: number; varies: boolean; soldOut: boolean; donation?: boolean }
export interface Heading { blockId: string; anchor: string; level: number; text: string }

export interface RenderContext {
  mode: 'edit' | 'public';
  siteName: string;
  language: string;
  /** Langue des textes fixes du site. */
  lang: Lang;
  /** Préfixe des adresses dans la seconde langue (`/en`), vide dans la principale. */
  base: string;
  /** Ce qui est affiché dans chaque langue d'un site bilingue; absent ou vide sinon. */
  alternates?: { lang: Lang; href: string; current: boolean; exact: boolean }[];
  /** Dans l'éditeur : langue des messages destinés à la personne qui édite. */
  editorLang?: Lang;
  pages: PageRef[];
  menus: Menu[];
  forms: Form[];
  posts: PostSummary[];
  polls?: Poll[];
  /** Ce que la personne courante voit des sondages affichés; absent dans l'éditeur. */
  pollStates?: Record<string, PollState>;
  categories: CategoryRef[];
  activities?: ActivitySummary[];
  /** Formulaires d'inscription affichés dans la page, par identifiant d'activité; absent dans l'éditeur. */
  signups?: Record<string, SignupState>;
  products?: ProductSummary[];
  /** Devise des prix de la boutique. */
  currency?: string;
  /** Nombre d'articles dans le panier de la personne; absent dans l'éditeur. */
  cartCount?: number;
  /** Sert à déplier les blocs modèles. */
  blockTemplates?: BlockTemplate[];
  /** Personne connectée sur le site; null dans l'éditeur et pour un visiteur anonyme. */
  viewer: { name: string; staff?: boolean } | null;
  /** Inscription libre ouverte. */
  canRegister: boolean;
  /** Les visiteurs peuvent s'abonner à l'infolettre : Pro, SMTP et PUBLIC_URL. */
  canSubscribe: boolean;
  /** « Mot de passe oublié » est possible : SMTP et PUBLIC_URL. */
  canReset: boolean;
  headings: Heading[];
  /** Valeurs des variables `{{nom}}`, sauf `page`, qui suit `title`. */
  vars: Record<string, string>;
  /** Données liées, déjà associées aux propriétés et nettoyées, par identifiant de bloc. */
  data: Record<string, Record<string, string>[]>;
  path: string;
  /** Jour `AAAA-MM-JJ` dans le fuseau du site. */
  today: string;
  /** Fuseau du site; vide ou absent : celui de la machine. */
  timeZone?: string;
  /** Adresse publique complète et titre de ce qui est affiché; l'adresse est vide dans l'éditeur. */
  url: string;
  title: string;
  pageNumber: number;
  formSent: string;
  formError: string;
  /** Dans l'éditeur : onglet affiché par bloc Onglets; sinon le premier. */
  openTabs?: Record<string, string>;
  /** Blocs en erreur, laissés vides sur le site. */
  omit?: ReadonlySet<Block>;
  /** Dimensions des images de la médiathèque, par identifiant. Absentes dans l'éditeur. */
  images?: Record<string, [width: number, height: number]>;
  /** Taille en octets des documents de la médiathèque, par identifiant. Absente dans l'éditeur. */
  files?: Record<string, number>;
}

export interface RenderArgs<P> { props: P; ctx: RenderContext; blockId: string; rows: Record<string, string>[] | undefined; slot?: (tab: string) => ReactNode }

export interface BlockDefinition<P = Record<string, unknown>> {
  type: string;
  label: string;
  /** Nom d'icône lucide-react. */
  icon: string;
  description: string;
  schema: z.ZodType<P>;
  defaults: P;
  defaultSpan: number;
  fields: BlockField[];
  /** Propriétés contenant du HTML, nettoyées à l'enregistrement. `liste.champ` vise un champ de chaque élément. */
  htmlProps?: string[];
  bindable?: BindableProp[];
  /** true : le bloc affiche toutes les lignes; sinon seulement la première. */
  bindsList?: boolean;
  /** Nombre de lignes proposé et maximal pour un bloc qui affiche une liste (12 et 100 par défaut). */
  defaultLimit?: number;
  maxLimit?: number;
  /** Colonnes de tableau : les propriétés `c1`, `c2`… se règlent avec leur en-tête dans le panneau Données. */
  tableColumns?: number;
  /** Applique une ligne de données aux propriétés (par défaut : copie clé à clé). */
  applyRow?: (props: P, row: Record<string, string>) => P;
  /** Propriétés telles qu'elles valent ce jour-là; null : le bloc est absent du site. */
  atDate?: (props: P, today: string) => P | null;
  /** Trie et écarte les lignes liées avant d'appliquer la limite de la source. */
  selectRows?: (props: P, rows: Record<string, string>[], today: string) => Record<string, string>[];
  render: (args: RenderArgs<P>) => ReactNode;
}

export function defineBlock<S extends z.ZodType>(def: Omit<BlockDefinition<z.output<S>>, 'schema'> & { schema: S }) {
  return def as unknown as BlockDefinition;
}
