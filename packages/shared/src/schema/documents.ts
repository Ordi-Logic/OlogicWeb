import { z } from 'zod';
import { RESERVED_SLUGS, SLUG_RE, zCss, zHref, zId, zImage, zStamps, zVisibility } from './common';
import { allBlocks, zLayout } from './layout';
import { PART_KEYS } from '../parts';
import { LANGS, msg, type Lang, type Msg } from '../i18n';

/** Rôles cumulables. `membre` n'a accès qu'au contenu réservé du site et ne se cumule avec aucun autre. */
export const ROLES = ['membre', 'admin', 'web', 'lecture', 'boutique', 'remise', 'activites', 'presences'] as const;
export const zRole = z.enum(ROLES);
export type Role = z.infer<typeof zRole>;
export const ROLE_LABELS: Record<Role, Msg> = {
  membre: msg('Membre du site'), admin: msg('Administrateur'), web: msg('Gestionnaire du site web'), lecture: msg('Lecture'),
  boutique: msg('Gestionnaire de la boutique'), remise: msg('Remise à la porte'), activites: msg('Gestionnaire d’activités'), presences: msg('Présences'),
};
/** Les rôles qui ouvrent l'administration complète, et non seulement les écrans de la porte. */
export const ANY_MODULE = ['lecture', 'boutique', 'activites'] as const;
/** Les gestionnaires : chacun écrit dans son module. */
export const MANAGERS = ['web', 'boutique', 'activites'] as const;
/** La hiérarchie : un rôle donne aussi tout ce que donnent ses enfants. */
export const ROLE_CHILDREN: Partial<Record<Role, readonly Role[]>> = { admin: ['web', 'boutique', 'activites'], web: ['lecture'], boutique: ['remise'], activites: ['presences'] };

/** Les rôles cochés et tous ceux qu'ils incluent. */
export function effectiveRoles(roles: readonly Role[]): Set<Role> {
  const all = new Set<Role>();
  const add = (role: Role) => {
    all.add(role);
    ROLE_CHILDREN[role]?.forEach(add);
  };
  roles.forEach(add);
  return all;
}
/** Vrai si l'un des rôles demandés est détenu, directement ou par héritage. */
export function hasRole(roles: readonly Role[], needed: Role | readonly Role[]): boolean {
  const own = effectiveRoles(roles);
  return (typeof needed === 'string' ? [needed] : needed).some((r) => own.has(r));
}
/** Un compte d'administration, quel qu'en soit le rôle. */
export const isStaff = (roles: readonly Role[]) => roles.some((r) => r !== 'membre');

/** Forme enregistrée : sans les rôles déjà inclus dans un autre, et sans `membre` à côté d'un rôle d'administration. */
export function normalizeRoles(roles: readonly Role[]): Role[] {
  const included = effectiveRoles(roles.flatMap((r) => ROLE_CHILDREN[r] ?? []));
  return ROLES.filter((r) => roles.includes(r) && !included.has(r) && (r !== 'membre' || !isStaff(roles)));
}
export const zRoles = z.array(zRole).min(1, 'Choisissez au moins un rôle').max(ROLES.length).transform(normalizeRoles);

const zName = z.string().trim().min(1, 'Nom requis').max(200);

/** Présents sur une traduction seulement : sa langue et le document d'origine. */
export const zTranslation = { lang: z.enum(LANGS).optional(), translationOf: zId.optional() };
/** Traductions gardées dans le document lui-même, par langue. */
const byLang = <S extends z.ZodType>(schema: S) => z.partialRecord(z.enum(LANGS), schema).optional();

/* ---------- Pages ---------- */
/** Barres latérales : des zones communes facultatives, de part et d'autre du contenu. */
export const SIDES = ['left', 'right'] as const;
export type Side = (typeof SIDES)[number];
export const SIDEBAR_WIDTH = { min: 180, max: 480, initial: 260 } as const;

export const zContent = z.object({
  title: z.string().trim().min(1, 'Titre requis').max(200),
  seo: z
    .object({
      title: z.string().max(200).default(''),
      description: z.string().max(500).default(''),
      image: zImage.default(''),
      noindex: z.boolean().default(false),
    })
    .prefault({}),
  css: z.string().max(200000).default(''),
  visibility: zVisibility,
  layout: zLayout.prefault({}),
  /** Réglages d'une barre latérale. Facultatifs, pour que les contenus déjà enregistrés restent identiques. */
  sidebar: z.object({ width: z.number().int().min(SIDEBAR_WIDTH.min).max(SIDEBAR_WIDTH.max).default(SIDEBAR_WIDTH.initial), collapsed: z.boolean().default(false) }).optional(),
  /** Barres latérales que cette page n'affiche pas. */
  hideSidebars: z.array(z.enum(SIDES)).max(2).optional(),
});
export type Content = z.infer<typeof zContent>;

export const zSlug = z
  .string()
  .max(200)
  .regex(SLUG_RE, 'Adresse invalide : minuscules, chiffres et tirets seulement')
  .refine((s) => !RESERVED_SLUGS.includes(s.split('/')[0]), 'Cette adresse est réservée par le système');

/** Zones communes, dans l'ordre de la page. */
export const ZONE_KINDS = ['header', 'sidebar-left', 'sidebar-right', 'footer'] as const;
export type ZoneKind = (typeof ZONE_KINDS)[number];
export const PAGE_KINDS = ['page', ...ZONE_KINDS] as const;
export const sideOf = (kind: (typeof PAGE_KINDS)[number]): Side | null => (kind === 'sidebar-left' ? 'left' : kind === 'sidebar-right' ? 'right' : null);
export const zPage = z.object({
  _id: zId,
  kind: z.enum(PAGE_KINDS).default('page'),
  ...zTranslation,
  slug: zSlug,
  draft: zContent,
  published: zContent.nullable().default(null),
  publishedAt: z.string().nullable().default(null),
  version: z.number().int().min(1).default(1),
  updatedBy: z.string().default(''),
  ...zStamps,
});
export type Page = z.infer<typeof zPage>;

export const zTemplate = z.object({
  _id: zId,
  name: zName,
  description: z.string().max(500).default(''),
  content: zContent,
  ...zStamps,
});
export type Template = z.infer<typeof zTemplate>;

/* ---------- Blocs modèles ---------- */
export const TEMPLATE_FIELD_TYPES = ['text', 'textarea', 'date', 'time', 'select', 'image'] as const;
/** Affichage d'un champ date : `full`, le premier, est celui d'avant le choix. */
export const DATE_FORMATS = ['full', 'long', 'medium', 'weekday', 'day-month', 'numeric', 'iso'] as const;
export type DateFormat = (typeof DATE_FORMATS)[number];
export const zTemplateField = z.object({
  /** Utilisé dans les textes sous la forme `{{key}}`; prime sur la variable du site de même nom. */
  key: z.string().regex(/^[a-z][a-z0-9_]{0,40}$/, 'Nom de champ invalide : minuscules, chiffres et _'),
  label: z.string().trim().min(1, 'Libellé du champ requis').max(200),
  type: z.enum(TEMPLATE_FIELD_TYPES),
  default: z.string().max(5000).default(''),
  options: z.array(z.string().trim().min(1).max(200)).max(100).default([]),
  /** Champ image : l'image du modèle qu'il remplace, sous la forme `bloc/chemin` (`abc/images.0.src`). */
  target: z.string().max(200).default(''),
  /** Champ date : sa forme à l'écran. */
  format: z.enum(DATE_FORMATS).default('full'),
});
export type TemplateField = z.infer<typeof zTemplateField>;

/** Ce qu'un bloc figé copie de son modèle. */
export const zTemplateContent = z.object({
  fields: z
    .array(zTemplateField)
    .max(30)
    .default([])
    .refine((f) => new Set(f.map((x) => x.key)).size === f.length, 'Deux champs ont le même nom'),
  layout: zLayout.prefault({}).refine((l) => allBlocks(l).every((b) => b.type !== 'modele'), 'Un bloc modèle ne peut pas en contenir un autre'),
  css: z.string().max(20000).default(''),
});
export type TemplateContent = z.infer<typeof zTemplateContent>;
export const zBlockTemplate = zTemplateContent.extend({
  _id: zId,
  name: zName,
  description: z.string().max(500).default(''),
  /** Vrai : les blocs insérés suivent le modèle. Faux : chacun garde la copie faite à son insertion. */
  sync: z.boolean().default(true),
  ...zTranslation,
  ...zStamps,
});
export type BlockTemplate = z.infer<typeof zBlockTemplate>;

/* ---------- Catégories ---------- */
export const zCategory = z.object({
  _id: zId,
  name: zName,
  slug: z.string().max(200).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Adresse invalide'),
  /** Vide : catégorie principale. Une sous-catégorie ne peut pas en avoir à son tour. */
  parentId: z.string().max(64).default(''),
  description: z.string().max(500).default(''),
  translations: byLang(z.object({ name: z.string().max(200).default(''), description: z.string().max(500).default('') })),
  ...zStamps,
});
export type Category = z.infer<typeof zCategory>;

/** Les catégories principales, chacune suivie de ses sous-catégories. */
export function categoryTree<C extends { _id: string; parentId: string }>(list: C[]): { category: C; depth: 0 | 1 }[] {
  const ids = new Set(list.filter((c) => !c.parentId).map((c) => c._id));
  return list
    .filter((c) => !ids.has(c.parentId))
    .flatMap((c) => [{ category: c, depth: 0 as const }, ...list.filter((x) => x.parentId === c._id).map((x) => ({ category: x, depth: 1 as const }))]);
}

/* ---------- Articles ---------- */
const zDay = z.union([z.literal(''), z.iso.date('Date invalide')]).default('');

export const zPost = z.object({
  _id: zId,
  title: zName,
  slug: z.string().max(200).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Adresse invalide'),
  excerpt: z.string().max(1000).default(''),
  cover: zImage.default(''),
  categories: z.array(zId).max(20).default([]),
  /** Ancien champ unique, encore présent dans les exports antérieurs : converti à l'enregistrement. */
  category: z.string().trim().max(80).optional(),
  /** Texte des articles antérieurs aux blocs; vide dès que `layout` contient des blocs. */
  html: z.string().max(500000).default(''),
  layout: zLayout.prefault({}),
  status: z.enum(['draft', 'published']).default('draft'),
  publishedAt: z.string().nullable().default(null),
  author: z.string().max(200).default(''),
  ...zTranslation,
  /** Fenêtre de mise en ligne d'un article publié, bornes incluses; vide : sans limite. */
  startDate: zDay,
  endDate: zDay,
  /** Plus de nouveaux commentaires; ceux déjà approuvés restent. Absent : ouverts selon le réglage du site. */
  commentsClosed: z.boolean().optional(),
  ...zStamps,
}).refine((p) => !p.startDate || !p.endDate || p.startDate <= p.endDate, { message: 'La fin doit suivre le début', path: ['endDate'] });
export type Post = z.infer<typeof zPost>;

/** Jour `AAAA-MM-JJ` dans ce fuseau; vide : fuseau de la machine. */
export const dayIn = (timeZone: string, now = new Date()) =>
  new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone: timeZone || undefined }).format(now);

/** Où se situe `today` par rapport à la fenêtre de mise en ligne; les anciens articles n'en ont pas. */
export const postPeriod = (post: { startDate?: string; endDate?: string }, today: string) =>
  post.startDate && post.startDate > today ? 'avant' : post.endDate && post.endDate < today ? 'apres' : 'en-ligne';

/* ---------- Menus ---------- */
export const MENU_VISIBILITY = { all: msg('Tout le monde'), members: msg('Personnes connectées'), guests: msg('Visiteurs non connectés') } as const;
export const MENU_DISPLAY = { dropdown: msg('Liste déroulante'), list: msg('Liste détaillée'), panel: msg('Panneau en colonnes'), mega: msg('Méga menu'), cards: msg('Cartes avec images'), tabs: msg('Onglets latéraux') } as const;
const MENU_DISPLAYS = Object.keys(MENU_DISPLAY) as (keyof typeof MENU_DISPLAY)[];
const zMenuLeaf = z.object({
  id: zId,
  label: z.string().trim().min(1, 'Libellé requis').max(100),
  /** Page liée : le lien suit la page si son adresse change. */
  pageId: z.string().max(64).default(''),
  /** Catégorie d'articles liée. */
  categoryId: z.string().max(64).default(''),
  href: zHref.default(''),
  visibility: z.enum(['all', 'members', 'guests']).default('all'),
  /** Texte affiché sous le lien dans un panneau; vide : celui de la catégorie ou de l'article. */
  description: z.string().trim().max(200).default(''),
  /** Image de la tuile dans un sous-menu en cartes; vide : la couverture de l'article. */
  image: zImage.default(''),
  /** Pour une catégorie : ses sous-catégories placées en sous-menu. */
  subcategories: z.boolean().default(false),
  /** Pour une catégorie : nombre d'articles récents placés en sous-menu; 0, simple lien. */
  articles: z.number().int().min(0).max(20).default(0),
});
export type MenuLeaf = z.infer<typeof zMenuLeaf>;
/** Deuxième niveau : un lien, ou le titre d'un groupe de liens. */
const zMenuGroup = zMenuLeaf.extend({ children: z.array(zMenuLeaf).max(30).default([]) });
export type MenuGroup = z.infer<typeof zMenuGroup>;
export const zMenuItem = zMenuLeaf.extend({
  /** Présentation du sous-menu dans un menu horizontal. */
  display: z.enum(MENU_DISPLAYS).default('dropdown'),
  children: z.array(zMenuGroup).max(30).default([]),
});
export type MenuItem = z.infer<typeof zMenuItem>;
export const zMenu = z.object({ _id: zId, name: zName, items: z.array(zMenuItem).max(50).default([]), ...zTranslation, ...zStamps });
export type Menu = z.infer<typeof zMenu>;

/* ---------- Formulaires ---------- */
export const FORM_FIELD_TYPES = ['text', 'email', 'tel', 'textarea', 'select', 'radio', 'checkbox', 'checkboxes', 'date', 'number'] as const;
export const zFormField = z.object({
  id: zId,
  name: z.string().regex(/^[a-z][a-z0-9_]{0,40}$/, 'Nom technique invalide'),
  type: z.enum(FORM_FIELD_TYPES),
  label: z.string().trim().min(1, 'Libellé requis').max(200),
  required: z.boolean().default(false),
  placeholder: z.string().max(200).default(''),
  help: z.string().max(300).default(''),
  options: z.array(z.string().trim().min(1).max(200)).max(100).default([]),
  half: z.boolean().default(false),
});
/** `optionLabels` : libellés traduits des choix, calculés à l'affichage et jamais enregistrés. */
export type FormField = z.infer<typeof zFormField> & { optionLabels?: string[] };
/** Liste de champs d'un formulaire ou d'une activité. */
export const zFormFields = (max: number) =>
  z
    .array(zFormField)
    .max(max)
    .default([])
    .refine((f) => new Set(f.map((x) => x.name)).size === f.length, 'Deux champs ont le même nom technique');
/** Textes traduits des champs, par identifiant; `options` suit l'ordre des choix. */
export const zFieldTexts = z
  .record(z.string(), z.object({ label: z.string().max(200).default(''), placeholder: z.string().max(200).default(''), help: z.string().max(300).default(''), options: z.array(z.string().max(200)).max(100).default([]) }))
  .default({});
export type FieldTexts = z.infer<typeof zFieldTexts>;
/** Réponses aux champs, par nom technique. */
export type FieldValues = Record<string, string | string[] | boolean>;
export const zForm = z.object({
  _id: zId,
  name: zName,
  fields: zFormFields(60),
  submitLabel: z.string().trim().min(1).max(80).default('Envoyer'),
  successMessage: z.string().max(500).default('Merci, votre message a bien été envoyé.'),
  /** Destinataire de l'avis envoyé à chaque réponse; vide : aucun avis. */
  notifyEmail: z.union([z.literal(''), z.string().trim().pipe(z.email('Adresse courriel invalide'))]).optional(),
  /** Vérification anti-robot (preuve de travail) exigée à l'envoi. */
  captcha: z.boolean().optional(),
  translations: byLang(
    z.object({
      name: z.string().max(200).default(''),
      submitLabel: z.string().max(80).default(''),
      successMessage: z.string().max(500).default(''),
      fields: zFieldTexts,
    }),
  ),
  ...zStamps,
});
export type Form = z.infer<typeof zForm>;

/* ---------- Sondages ---------- */
export const POLL_FIELD_TYPES = ['radio', 'checkboxes', 'select', 'text', 'textarea'] as const satisfies readonly (typeof FORM_FIELD_TYPES)[number][];
/** Questions dont les réponses se comptent, et dont le résultat peut être montré au public. */
export const isChoice = (f: Pick<FormField, 'type'>) => f.type === 'radio' || f.type === 'checkboxes' || f.type === 'select';
export const POLL_ACCESS = ['members', 'public'] as const;
/** Quand les résultats sont montrés : après son vote, après la clôture, ou jamais. */
export const POLL_RESULTS = ['voted', 'closed', 'never'] as const;
export const zPoll = z.object({
  _id: zId,
  name: zName,
  description: z.string().max(2000).default(''),
  fields: zFormFields(30).refine((list) => list.every((f) => (POLL_FIELD_TYPES as readonly string[]).includes(f.type)), 'Type de question non permis').refine((list) => list.every((f) => !isChoice(f) || f.options.length), 'Une question à choix a besoin d’au moins un choix'),
  access: z.enum(POLL_ACCESS).default('members'),
  results: z.enum(POLL_RESULTS).default('voted'),
  open: z.boolean().default(true),
  /** Dernier jour pour voter; vide : sans limite. */
  closesOn: z.union([z.literal(''), z.iso.date('Date invalide')]).default(''),
  translations: byLang(z.object({ name: z.string().max(200).default(''), description: z.string().max(2000).default(''), fields: zFieldTexts })),
  ...zStamps,
});
export type Poll = z.infer<typeof zPoll>;
export const pollOpen = (p: Pick<Poll, 'open' | 'closesOn'>, today: string) => p.open && (!p.closesOn || today <= p.closesOn);
/** `counts` : votes de chaque choix, par nom technique de question et dans l'ordre des choix. `answered` : votes ayant répondu à la question. */
export interface PollTally { total: number; counts: Record<string, number[]>; answered: Record<string, number> }
/** Ce que la personne courante peut voir d'un sondage; `results` : null tant qu'ils ne lui sont pas montrés. */
export interface PollState { voted: boolean; results: PollTally | null }

/* ---------- Activités ---------- */
export const ACTIVITY_ACCESS = ['members', 'public'] as const;
export const zActivity = z
  .object({
    _id: zId,
    title: zName,
    date: z.iso.date('Date invalide'),
    endDate: z.union([z.literal(''), z.iso.date('Date invalide')]).default(''),
    time: z.union([z.literal(''), z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Heure invalide')]).default(''),
    /** Vide : non précisée. `00:00` : minuit, à la fin du dernier jour. */
    endTime: z.union([z.literal(''), z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Heure invalide')]).default(''),
    place: z.string().trim().max(200).default(''),
    description: z.string().max(2000).default(''),
    /** Texte libre; les blocs Agenda et Activité peuvent filtrer dessus. */
    category: z.string().trim().max(80).default(''),
    /** 0 : places illimitées. */
    capacity: z.number().int().min(0).max(100000).default(0),
    /** Personnes permises par inscription; 1 : le nombre n'est pas demandé. */
    maxPersons: z.number().int().min(1).max(50).default(1),
    /** Questions ajoutées au formulaire d'inscription. */
    fields: zFormFields(30),
    /** Dernier jour pour s'inscrire; vide : le jour de l'activité. */
    deadline: z.union([z.literal(''), z.iso.date('Date invalide')]).default(''),
    access: z.enum(ACTIVITY_ACCESS).default('members'),
    open: z.boolean().default(true),
    /** Jours avant l'activité où les inscrits confirmés reçoivent un rappel; 0 : aucun. */
    reminderDays: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(7)]).default(0),
    /** Événement importé de Google Agenda : ses dates et ses textes s'y gèrent. `removed` : annulé, mais il a des inscrits. */
    google: z.object({ key: z.string().max(600), removed: z.boolean().default(false) }).optional(),
    translations: byLang(z.object({ title: z.string().max(200).default(''), place: z.string().max(200).default(''), description: z.string().max(2000).default(''), category: z.string().max(80).default(''), fields: zFieldTexts })),
    ...zStamps,
  })
  .refine((a) => !a.endDate || a.date <= a.endDate, { message: 'La fin doit suivre le début', path: ['endDate'] })
  .refine((a) => !a.endTime || a.time, { message: 'Indiquez aussi l’heure de début', path: ['endTime'] })
  .refine((a) => !a.endTime || a.endTime === '00:00' || (a.endDate || a.date) > a.date || a.endTime > a.time, { message: 'La fin doit suivre le début', path: ['endTime'] });
export type Activity = z.infer<typeof zActivity>;

/** Plus grand nombre de copies créées en une fois. */
export const MAX_REPEATS = 52;
const laterDay = (day: string, days: number) => new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/** Dates d'une série, tous les `every` jours après `date`, jusqu'à `until` inclus; les jours avant `from` sont omis. */
export function repeatDates(date: string, every: number, until: string, from = ''): string[] {
  const dates: string[] = [];
  if (!date || !until || every < 1) return dates;
  for (let day = laterDay(date, every); day <= until && dates.length < MAX_REPEATS; day = laterDay(day, every)) if (day >= from) dates.push(day);
  return dates;
}

/** L'activité à une autre date : la fin et le dernier jour d'inscription se décalent d'autant. */
export function moveActivity(a: Activity, date: string): Activity {
  const days = Math.round((Date.parse(date) - Date.parse(a.date)) / 86_400_000);
  return { ...a, date, endDate: a.endDate && laterDay(a.endDate, days), deadline: a.deadline && laterDay(a.deadline, days) };
}

/** Les inscriptions sont acceptées ce jour-là. */
export const signupOpen = (a: Pick<Activity, 'open' | 'deadline' | 'date' | 'google'>, today: string) => a.open && !a.google?.removed && today <= (a.deadline || a.date);

/** Champs d'une activité importée que Google Agenda détermine. */
export const GOOGLE_FIELDS = ['title', 'date', 'endDate', 'time', 'endTime', 'place', 'description'] as const;

/** État de la synchronisation vu par l'administration, sans l'adresse secrète. */
export interface CalendarStatus { configured: boolean; lastSync: string; error: string; result: { created: number; updated: number; removed: number } | null }

export type RegistrationStatus = 'confirmed' | 'waiting';
/** Plus grand groupe qu'une inscription peut annoncer : jamais plus que les places de l'activité. */
export const groupLimit = (a: { maxPersons?: number; capacity: number }) => Math.min(a.maxPersons ?? 1, a.capacity || Infinity);
/** Personnes comptées par ces inscriptions; les anciennes en valent une. */
export const headCount = (list: { persons?: number }[]) => list.reduce((total, r) => total + (r.persons ?? 1), 0);
/** Inscription vue par l'administration, sans le jeton d'annulation. */
export interface Registration { _id: string; activityId: string; name: string; email: string; phone?: string; note?: string; persons?: number; answers?: FieldValues; userId?: string; status: RegistrationStatus; createdAt: string;
  /** Personnes venues, de 0 à `persons`; absent tant que rien n'est noté. */
  attended?: number; attendedAt?: string; attendedBy?: string;
  /** Ajoutée à l'activité, sans inscription préalable; son courriel peut être vide. */
  walkIn?: boolean }

/* ---------- Présences ---------- */
export type AttendancePerson = Pick<Registration, '_id' | 'name' | 'email' | 'status' | 'walkIn'> & { persons: number; attended: number };
/** `registered` : personnes inscrites et confirmées; `present` : toutes les personnes venues, sur place comprises. */
export interface AttendanceActivity { _id: string; title: string; date: string; endDate: string; time: string; endTime: string; place: string; registered: number; present: number }
/** `started` : le jour de l'activité est arrivé, on peut y ajouter des personnes. */
export interface AttendanceSheet { activity: AttendanceActivity; started: boolean; people: AttendancePerson[] }
/** `present` et `absent` portent sur les inscrits; `walkIns` s'ajoute aux présents. */
export interface AttendanceCounts { registered: number; present: number; absent: number; walkIns: number }
export interface AttendanceReport {
  from: string;
  to: string;
  rows: (AttendanceCounts & { _id: string; title: string; date: string })[];
  totals: AttendanceCounts;
  /** Liste nominative, quand une seule activité est demandée. */
  people?: AttendancePerson[];
}

/* ---------- Courriels aux membres ---------- */
export type MailingStatus = 'sending' | 'stopped' | 'done';
export type MailingAudience = { type: 'members' } | { type: 'subscribers' } | { type: 'activity'; activityId: string };

/** Abonné confirmé à l'infolettre, vu par l'administration. */
export interface Subscriber { email: string; lang: Lang; confirmedAt: string }
/** Envoi groupé vu par l'administration, sans la liste des adresses. `next` : destinataires déjà traités. */
export interface Mailing { _id: string; subject: string; text: string; audience: MailingAudience; activityTitle?: string; total: number; next: number; sent: number; failed: number; status: MailingStatus; createdAt: string; by: string }

/** Valide une réponse selon la définition des champs. */
export function validateSubmission(form: { fields: FormField[] }, body: Record<string, unknown>) {
  const values: FieldValues = {};
  const errors: Record<string, string> = {};
  for (const f of form.fields) {
    const raw = body[f.name];
    if (f.type === 'checkbox') {
      values[f.name] = raw === 'on' || raw === 'true' || raw === true;
      if (f.required && !values[f.name]) errors[f.name] = 'Cette case doit être cochée.';
      continue;
    }
    if (f.type === 'checkboxes') {
      const list = (Array.isArray(raw) ? raw : raw === undefined ? [] : [raw]).map(String);
      if (list.some((v) => !f.options.includes(v))) errors[f.name] = 'Choix invalide.';
      else if (f.required && !list.length) errors[f.name] = 'Choisissez au moins une option.';
      values[f.name] = list;
      continue;
    }
    const v = (Array.isArray(raw) ? String(raw[0]) : raw === undefined || raw === null ? '' : String(raw)).trim();
    values[f.name] = v;
    if (!v) {
      if (f.required) errors[f.name] = 'Ce champ est requis.';
      continue;
    }
    if (v.length > 10000) errors[f.name] = 'Texte trop long.';
    else if (f.type === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) errors[f.name] = 'Adresse courriel invalide.';
    else if (f.type === 'number' && !Number.isFinite(Number(v))) errors[f.name] = 'Nombre invalide.';
    else if (f.type === 'date' && !/^\d{4}-\d{2}-\d{2}$/.test(v)) errors[f.name] = 'Date invalide.';
    else if ((f.type === 'select' || f.type === 'radio') && !f.options.includes(v)) errors[f.name] = 'Choix invalide.';
  }
  return { values, errors, ok: Object.keys(errors).length === 0 };
}

/* ---------- Thèmes ---------- */
export const FONTS = {
  inter: { label: 'Inter', stack: "'Inter Variable', system-ui, sans-serif" },
  'work-sans': { label: 'Work Sans', stack: "'Work Sans Variable', system-ui, sans-serif" },
  nunito: { label: 'Nunito', stack: "'Nunito Variable', system-ui, sans-serif" },
  'space-grotesk': { label: 'Space Grotesk', stack: "'Space Grotesk Variable', system-ui, sans-serif" },
  fraunces: { label: 'Fraunces', stack: "'Fraunces Variable', Georgia, serif" },
  'playfair-display': { label: 'Playfair Display', stack: "'Playfair Display Variable', Georgia, serif" },
  'source-serif-4': { label: 'Source Serif 4', stack: "'Source Serif 4 Variable', Georgia, serif" },
  'jetbrains-mono': { label: 'JetBrains Mono', stack: "'JetBrains Mono Variable', ui-monospace, monospace" },
  systeme: { label: 'Police du système', stack: 'system-ui, sans-serif' },
} as const;
export type FontKey = keyof typeof FONTS;
const zFont = z.enum(Object.keys(FONTS) as [FontKey, ...FontKey[]]);

export const zTokens = z.object({
  colors: z
    .object({
      background: zCss.default('#ffffff'),
      surface: zCss.default('#f3f5f7'),
      text: zCss.default('#1a2230'),
      muted: zCss.default('#566072'),
      primary: zCss.default('#1f5fbf'),
      onPrimary: zCss.default('#ffffff'),
      accent: zCss.default('#0f8a6d'),
      border: zCss.default('#d9dee5'),
    })
    .prefault({}),
  fontHeading: zFont.default('inter'),
  fontBody: zFont.default('inter'),
  headingWeight: zCss.default('700'),
  baseSize: zCss.default('17px'),
  scale: z.number().min(1).max(1.8).default(1.25),
  lineHeight: zCss.default('1.6'),
  radius: zCss.default('8px'),
  space: zCss.default('16px'),
  containerWidth: zCss.default('1160px'),
  /** Réglages des composants, voir parts.ts. */
  parts: z.partialRecord(z.enum(PART_KEYS), zCss).default({}),
});
export type Tokens = z.infer<typeof zTokens>;
export const zTheme = z.object({
  _id: zId,
  name: zName,
  description: z.string().max(500).default(''),
  tokens: zTokens.prefault({}),
  css: z.string().max(500000).default(''),
  ...zStamps,
});
export type Theme = z.infer<typeof zTheme>;

/* ---------- Données ---------- */
export const CONTENT_FIELD_TYPES = ['text', 'textarea', 'richtext', 'number', 'boolean', 'date', 'image', 'link', 'select'] as const;
export const zContentType = z.object({
  _id: zId,
  name: zName,
  fields: z
    .array(
      z.object({
        key: z.string().regex(/^[a-z][a-z0-9_]{0,40}$/, 'Clé invalide : minuscules, chiffres et _'),
        label: z.string().trim().min(1, 'Libellé requis').max(200),
        type: z.enum(CONTENT_FIELD_TYPES),
        required: z.boolean().default(false),
        options: z.array(z.string().trim().min(1).max(200)).max(100).default([]),
      }),
    )
    .max(60)
    .default([])
    .refine((f) => new Set(f.map((x) => x.key)).size === f.length, 'Deux champs ont la même clé'),
  ...zStamps,
});
export type ContentType = z.infer<typeof zContentType>;

export const zEntry = z.object({
  _id: zId,
  typeId: zId,
  values: z.record(z.string(), z.unknown()).default({}),
  status: z.enum(['draft', 'published']).default('published'),
  /** Valeurs des champs texte traduits. */
  translations: byLang(z.record(z.string(), z.string().max(200000))),
  ...zStamps,
});
export type Entry = z.infer<typeof zEntry>;

/** Construit le schéma des valeurs d'une collection personnalisée. Les clés inconnues sont retirées. */
export function entryValuesSchema(type: ContentType) {
  const shape: Record<string, z.ZodType> = {};
  for (const f of type.fields) {
    const req = `${f.label} : valeur requise`;
    if (f.type === 'number') {
      const n = z.preprocess((v) => (v === '' || v === undefined ? null : typeof v === 'string' ? Number(v) : v), z.number(`${f.label} : nombre invalide`).nullable());
      shape[f.key] = f.required ? n.refine((v) => v !== null, req) : n;
    } else if (f.type === 'boolean') shape[f.key] = z.boolean().default(false);
    else {
      let s: z.ZodType<string> = z.string().max(200000).default('') as unknown as z.ZodType<string>;
      if (f.type === 'image') s = zImage.default('') as unknown as z.ZodType<string>;
      if (f.type === 'link') s = zHref.default('') as unknown as z.ZodType<string>;
      if (f.type === 'date') s = s.refine((v) => !v || /^\d{4}-\d{2}-\d{2}$/.test(v), `${f.label} : date invalide`);
      if (f.type === 'select') s = s.refine((v) => !v || f.options.includes(v), `${f.label} : choix invalide`);
      shape[f.key] = f.required ? s.refine((v) => v.trim() !== '', req) : s;
    }
  }
  return z.object(shape);
}

export const zDataSource = z.object({
  _id: zId,
  name: zName,
  url: z.url({ protocol: /^https?$/, error: 'Adresse http(s) requise' }).max(2000),
  headers: z
    .array(z.object({ name: z.string().regex(/^[A-Za-z0-9-]{1,80}$/, "Nom d'en-tête invalide"), value: z.string().max(4000).regex(/^[^\r\n]*$/) }))
    .max(20)
    .default([]),
  /** Chemin vers la liste dans la réponse, ex. : data.items */
  itemsPath: z.string().max(200).default(''),
  cacheSeconds: z.number().int().min(0).max(86400).default(300),
  ...zStamps,
});
export type DataSource = z.infer<typeof zDataSource>;

/* ---------- Réglages et utilisateurs ---------- */
/** Variables fournies, utilisables dans les textes sous la forme `{{nom}}`. */
export const BUILTIN_VARS = {
  date: msg('Date du jour'),
  heure: msg('Heure'),
  jour: msg('Jour de la semaine'),
  mois: msg('Mois'),
  annee: msg('Année'),
  site: msg('Nom du site'),
  page: msg('Titre de la page'),
  visiteur: msg('Nom de la personne connectée'),
} as const;

export const zVariable = z.object({
  name: z
    .string()
    .regex(/^[a-z][a-z0-9_]{0,40}$/, 'Nom de variable invalide : minuscules, chiffres et _')
    .refine((n) => !Object.hasOwn(BUILTIN_VARS, n), 'Ce nom de variable est réservé'),
  value: z.string().max(1000),
});

export const isTimeZone = (v: string) => {
  try {
    new Intl.DateTimeFormat('fr', { timeZone: v });
    return true;
  } catch {
    return false;
  }
};

export const COMMENT_ACCESS = ['off', 'members', 'all'] as const;

/** Commentaire d'un article. Son courriel n'est jamais montré sur le site. */
export interface Comment { _id: string; postId: string; name: string; email: string; userId?: string; text: string; status: 'pending' | 'approved'; createdAt: string }
/** Vu par l'administration, avec l'article commenté. */
export type ModeratedComment = Comment & { post: { title: string; slug: string; lang?: string } };

export const zSettings = z.object({
  _id: z.literal('site').default('site'),
  siteName: z.string().trim().min(1, 'Nom du site requis').max(200).default('Mon site'),
  description: z.string().max(500).default(''),
  language: z.string().regex(/^[a-z]{2}(-[A-Z]{2})?$/, 'Code de langue invalide (ex. : fr, fr-CA)').default('fr'),
  /** Vrai : le contenu existe aussi dans l'autre langue (français ou anglais). */
  bilingual: z.boolean().default(false),
  translations: byLang(z.object({ siteName: z.string().max(200).default(''), description: z.string().max(500).default(''), variables: z.record(z.string(), z.string().max(1000)).default({}) })).default({}),
  homePageId: z.string().max(64).default(''),
  activeThemeId: z.string().max(64).default(''),
  favicon: zImage.default(''),
  /** Vide : fuseau du serveur. */
  timeZone: z.string().max(100).refine((v) => !v || isTimeZone(v), 'Fuseau horaire inconnu').default(''),
  variables: z
    .array(zVariable)
    .max(100)
    .default([])
    .refine((l) => new Set(l.map((v) => v.name)).size === l.length, 'Deux variables ont le même nom'),
  /** Inscription libre au site, avec courriel confirmé puis approbation. */
  registration: z.boolean().default(false),
  /** Mesure de la fréquentation, sans témoins ni adresses IP. */
  statistics: z.boolean().default(true),
  /** Garde la position GPS et les autres métadonnées des photos téléversées. */
  keepPhotoMetadata: z.boolean().default(false),
  /** Qui peut commenter les articles. */
  comments: z.enum(COMMENT_ACCESS).default('off'),
  updatedAt: z.string().default(''),
});
export type Settings = z.infer<typeof zSettings>;

export const zPassword = z.string().min(10, 'Le mot de passe doit compter au moins 10 caractères').max(200);
export const zEmail = z.string().trim().toLowerCase().pipe(z.email('Adresse courriel invalide')).pipe(z.string().max(200));

/** Facultatif, gardé tel que saisi : chiffres et séparateurs usuels, avec un poste au besoin. Vide : aucun. */
export const zPhone = z
  .string()
  .trim()
  .max(40, 'Numéro de téléphone invalide')
  .refine((v) => !v || (/^\+?[\d ().-]+(?: *(?:poste|ext\.?|x|#) *\d{1,6})?$/i.test(v) && v.replace(/\D/g, '').length >= 7), 'Numéro de téléphone invalide');

/** Serveur d'envoi saisi dans l'administration. Enregistré à part des réglages : il n'est ni exporté ni consultable. */
export const zSmtp = z
  .object({
    host: z.string().trim().min(1, 'Serveur SMTP requis').max(255).regex(/^[A-Za-z0-9.:_-]+$/, 'Nom de serveur invalide (ex. : smtp.exemple.com)'),
    port: z.number().int().min(1, 'Port invalide').max(65535, 'Port invalide'),
    /** `tls` : chiffré dès la connexion; `starttls` : chiffrement exigé après la connexion; `none` : en clair. */
    security: z.enum(['starttls', 'tls', 'none']),
    user: z.string().trim().max(200).default(''),
    /** Vide à l'enregistrement : inchangé. */
    password: z.string().max(500).default(''),
    from: zEmail,
    fromName: z.string().trim().max(100).default(''),
  });
export type SmtpConfig = z.infer<typeof zSmtp>;
/** Adresse publique saisie dans l'administration, sans chemin; vide : celle de `.env`. */
export const zPublicUrl = z.object({
  url: z.string().trim().max(300)
    .refine((v) => !v || /^https?:\/\/[^\s/?#@\\]+\/?$/i.test(v) && URL.canParse(v), 'Adresse invalide (ex. : https://www.exemple.com)')
    .transform((v) => (v ? new URL(v).origin : '')),
});
/** Ce que l'administration reçoit : jamais le mot de passe. */
export interface MailSettings { source: 'interface' | 'env' | null; config: (Omit<SmtpConfig, 'password'> & { hasPassword: boolean }) | null }

export type UserStatus = 'unconfirmed' | 'pending' | 'active';
export interface PublicUser {
  _id: string;
  name: string;
  email: string;
  phone?: string;
  roles: Role[];
  createdAt: string;
  lastLoginAt: string | null;
  /** Double authentification active. Le secret ne quitte jamais le serveur. */
  totp: boolean;
  status: UserStatus;
  /** Invitée, mais n'a pas encore choisi son mot de passe. */
  invited?: boolean;
  /** Langue d'interface choisie; absente : celle du navigateur. */
  language?: 'fr' | 'en';
}
/** Dossier de la médiathèque : un seul niveau. Son nom ne figure pas dans l'adresse des fichiers. */
export interface MediaFolder {
  _id: string;
  name: string;
}

export interface MediaItem {
  /** Identifiant du dossier; absent : à la racine. */
  folder?: string;
  /** Nombre de remplacements du contenu; absent pour un fichier jamais remplacé. */
  version?: number;
  _id: string;
  filename: string;
  contentType: string;
  size: number;
  url: string;
  uploadedAt: string;
}

/** Contenu qui cite un fichier. Pour une entrée, `id` désigne sa collection. */
export interface MediaUse {
  type: 'page' | 'post' | 'menu' | 'blockTemplate' | 'template' | 'theme' | 'settings' | 'form' | 'activity' | 'category' | 'entry' | 'redirect' | 'trash' | 'product';
  id: string;
  title: string;
  lang?: 'fr' | 'en';
}

/* ---------- Vérification du site ---------- */
export interface CheckIssue {
  kind: 'block' | 'link' | 'menu' | 'button' | 'image' | 'alt' | 'description';
  /** Contenu à corriger. */
  type: 'page' | 'post' | 'menu' | 'settings';
  id: string;
  title: string;
  lang?: 'fr' | 'en';
  /** Type du bloc en cause. */
  block?: string;
  /** Adresse, libellé ou image en cause. */
  detail: string;
}
export interface CheckReport { issues: CheckIssue[]; checked: number }
