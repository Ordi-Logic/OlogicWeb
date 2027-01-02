import { allBlocks, zImage, type Block, type BlockTemplate, type DateFormat, type Layout, type TemplateContent, type TemplateField } from '@ologic/shared';
import { getBlock } from './registry';
import { fillProps, type Vars } from './vars';

export interface TemplateInstance { templateId: string; values: Record<string, string>; frozen: TemplateContent | null }

const content = ({ fields, layout, css }: TemplateContent): TemplateContent => structuredClone({ fields, layout, css });

/** Propriétés d'un bloc qu'on insère : il suit le modèle, ou en garde une copie. */
export const templateProps = (t: BlockTemplate, values: Record<string, string>): TemplateInstance & Record<string, unknown> => ({ templateId: t._id, values, frozen: t.sync ? null : content(t) });

/** Le modèle qu'affiche une instance : sa copie, sinon le modèle actuel. */
export const templateOf = (props: Record<string, unknown>, templates: BlockTemplate[] = []): TemplateContent | undefined =>
  (props.frozen as TemplateContent | null | undefined) ?? templates.find((t) => t._id === props.templateId);

export interface ImageSlot { target: string; label: string; src: string }

type Item = Record<string, unknown>;

/** Les emplacements d'image d'un bloc : chemin dans ses propriétés et image actuelle. */
function blockSlots(block: Block): { path: string; src: string }[] {
  const def = getBlock(block.type);
  if (!def) return [];
  const props: Item = { ...(def.defaults as object), ...block.props };
  return def.fields.flatMap((f) => {
    if (f.kind === 'image') return [{ path: f.key, src: String(props[f.key] ?? '') }];
    const list = (props[f.key] ?? []) as Item[];
    // Une galerie encore vide offre son premier emplacement.
    if (f.kind === 'images') return (list.length ? list : [{}]).map((item, i) => ({ path: `${f.key}.${i}.src`, src: String(item.src ?? '') }));
    if (f.kind !== 'items') return [];
    return f.fields.filter((s) => s.kind === 'image').flatMap((s) => list.map((item, i) => ({ path: `${f.key}.${i}.${s.key}`, src: String(item[s.key] ?? '') })));
  });
}

/** Les images d'un modèle auxquelles un champ peut s'attacher. */
export function imageSlots(layout: Layout): ImageSlot[] {
  const slots = allBlocks(layout).flatMap((b) => blockSlots(b).map((s) => ({ target: `${b.id}/${s.path}`, src: s.src, type: b.type })));
  return slots.map(({ target, src, type }, i) => ({ target, src, label: `${i + 1}. ${getBlock(type)!.label} : ${src ? decodeURIComponent(src.split('/').pop()!.split('?')[0]) : 'vide'}` }));
}

/** Remplace, dans les propriétés d'un bloc, l'image désignée par `path`. */
function setImage(props: Item, path: string, src: string): Item {
  const [key, index, sub] = path.split('.');
  if (index === undefined) return { ...props, [key]: src };
  const list = [...((props[key] ?? []) as Item[])];
  const n = Number(index);
  // Une image retirée du modèle depuis l'attache n'est pas recréée; seule une galerie vide est remplie.
  if (!list[n] && (n !== 0 || sub !== 'src')) return props;
  list[n] = { ...(list[n] ?? { alt: '', caption: '', href: '' }), [sub]: src };
  return { ...props, [key]: list };
}

const DATE_OPTIONS: Record<Exclude<DateFormat, 'iso'>, Intl.DateTimeFormatOptions> = {
  full: { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' },
  long: { year: 'numeric', month: 'long', day: 'numeric' },
  medium: { year: 'numeric', month: 'short', day: 'numeric' },
  weekday: { weekday: 'long', month: 'long', day: 'numeric' },
  'day-month': { month: 'long', day: 'numeric' },
  numeric: { year: 'numeric', month: '2-digit', day: '2-digit' },
};

/** Une date `AAAA-MM-JJ` dans la forme choisie; toute autre valeur est rendue telle quelle. */
export function formatDateValue(value: string, format: DateFormat | undefined, language: string): string {
  if (format === 'iso' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const date = new Date(`${value}T12:00:00Z`);
  // Un champ enregistré avant le choix du format n'en a pas.
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString(language, { ...DATE_OPTIONS[format ?? 'full'], timeZone: 'UTC' });
}

/** Valeur telle qu'affichée. Les dates et les heures sont lues en UTC pour ne jamais changer de jour. */
function formatValue(field: TemplateField, value: string, language: string): string {
  if (field.type === 'date') return formatDateValue(value, field.format, language);
  if (field.type === 'time' && /^\d{2}:\d{2}$/.test(value)) {
    const time = new Date(`1970-01-01T${value}:00Z`);
    if (!Number.isNaN(time.getTime())) return time.toLocaleTimeString(language, { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' });
  }
  return value;
}

function expandBlock(block: Block, templates: BlockTemplate[], language: string): Block {
  const source = templateOf(block.props, templates);
  if (!source) return block;
  const values = (block.props.values ?? {}) as Record<string, string>;
  const vars: Vars = Object.fromEntries(source.fields.map((f) => [f.key, formatValue(f, values[f.key] ?? f.default, language)]));
  // Les images choisies, rangées par bloc. Sans choix, l'image du modèle reste.
  const images = source.fields.flatMap((f) => {
    const src = values[f.key] || f.default;
    // Les champs enregistrés avant l'arrivée des champs image n'ont pas de `target`.
    const [blockId, path] = (f.target ?? '').split('/');
    // La valeur vient du navigateur : seule une adresse d'image acceptée est placée dans la page.
    return f.type === 'image' && path && src && zImage.safeParse(src).success ? [{ blockId, path, src }] : [];
  });
  // L'identifiant de l'instance distingue les règles CSS et les ancres de deux insertions du même modèle.
  const scoped = (id: string) => `${block.id}-${id}`;
  const scopedParent = ({ parent }: Block) => parent && { parent: { ...parent, id: scoped(parent.id) } };
  return {
    ...block,
    // Imbriqué sous la classe du bloc, le CSS du modèle ne déborde pas sur la page.
    css: [source.css, block.css].filter(Boolean).join('\n'),
    inner: {
      sections: source.layout.sections.map((s) => ({
        ...s,
        id: scoped(s.id),
        blocks: s.blocks.filter((b) => b.type !== 'modele').map((b) => {
          const def = getBlock(b.type);
          if (!def) return { ...b, ...scopedParent(b), id: scoped(b.id) };
          const own = images.filter((i) => i.blockId === b.id).reduce((props, i) => setImage(props, i.path, i.src), { ...(def.defaults as object), ...b.props } as Item);
          return { ...b, ...scopedParent(b), id: scoped(b.id), props: fillProps(def, own, vars) };
        }),
      })),
    },
  };
}

/** Un modèle illisible reste replié, sans emporter la page. */
function safeExpand(block: Block, templates: BlockTemplate[], language: string): Block {
  try {
    return expandBlock(block, templates, language);
  } catch {
    return block;
  }
}

/** Déplie les blocs modèles. Une mise en page qui n'en contient pas est rendue telle quelle. */
export function expandLayout(layout: Layout, templates: BlockTemplate[] = [], language = 'fr'): Layout {
  if (!layout.sections.some((s) => s.blocks.some((b) => b.type === 'modele'))) return layout;
  return {
    sections: layout.sections.map((s) => (s.blocks.some((b) => b.type === 'modele') ? { ...s, blocks: s.blocks.map((b) => (b.type === 'modele' ? safeExpand(b, templates, language) : b)) } : s)),
  };
}
