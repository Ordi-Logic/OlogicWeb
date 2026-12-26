import type { Block, BlockTemplate, Layout, TemplateContent, TemplateField } from '@ologic/shared';
import { getBlock } from './registry';
import { fillProps, type Vars } from './vars';

export interface TemplateInstance { templateId: string; values: Record<string, string>; frozen: TemplateContent | null }

const content = ({ fields, layout, css }: TemplateContent): TemplateContent => structuredClone({ fields, layout, css });

/** Propriétés d'un bloc qu'on insère : il suit le modèle, ou en garde une copie. */
export const templateProps = (t: BlockTemplate, values: Record<string, string>): TemplateInstance & Record<string, unknown> => ({ templateId: t._id, values, frozen: t.sync ? null : content(t) });

/** Le modèle qu'affiche une instance : sa copie, sinon le modèle actuel. */
export const templateOf = (props: Record<string, unknown>, templates: BlockTemplate[] = []): TemplateContent | undefined =>
  (props.frozen as TemplateContent | null | undefined) ?? templates.find((t) => t._id === props.templateId);

/** Valeur telle qu'affichée. Les dates et les heures sont lues en UTC pour ne jamais changer de jour. */
function formatValue(field: TemplateField, value: string, language: string): string {
  if (field.type === 'date' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const date = new Date(`${value}T12:00:00Z`);
    if (!Number.isNaN(date.getTime())) return date.toLocaleDateString(language, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });
  }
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
  // L'identifiant de l'instance distingue les règles CSS et les ancres de deux insertions du même modèle.
  const scoped = (id: string) => `${block.id}-${id}`;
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
          return { ...b, id: scoped(b.id), props: def ? fillProps(def, { ...(def.defaults as object), ...b.props }, vars) : b.props };
        }),
      })),
    },
  };
}

/** Déplie les blocs modèles. Une mise en page qui n'en contient pas est rendue telle quelle. */
export function expandLayout(layout: Layout, templates: BlockTemplate[] = [], language = 'fr'): Layout {
  if (!layout.sections.some((s) => s.blocks.some((b) => b.type === 'modele'))) return layout;
  return {
    sections: layout.sections.map((s) => (s.blocks.some((b) => b.type === 'modele') ? { ...s, blocks: s.blocks.map((b) => (b.type === 'modele' ? expandBlock(b, templates, language) : b)) } : s)),
  };
}
