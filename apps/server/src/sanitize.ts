import sanitizeHtml from 'sanitize-html';
import { getBlock } from '@ologic/blocks';
import { dropOrphans, entryValuesSchema, isSafeHref, type ContentType, type Entry, type Layout, type TemplateContent } from '@ologic/shared';
import { HttpError } from './errors';

const TAGS = ['p', 'br', 'h2', 'h3', 'h4', 'strong', 'b', 'em', 'i', 'u', 's', 'a', 'ul', 'ol', 'li', 'blockquote', 'code', 'pre', 'hr', 'img', 'figure', 'figcaption', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'span', 'sub', 'sup'];

export const cleanHtml = (html: string) =>
  sanitizeHtml(html, {
    allowedTags: TAGS,
    allowedAttributes: { a: ['href', 'target', 'rel', 'title'], img: ['src', 'alt', 'width', 'height', 'loading'], p: ['style'], h2: ['style'], h3: ['style'], h4: ['style'], ol: ['start'], th: ['colspan', 'rowspan'], td: ['colspan', 'rowspan'] },
    allowedStyles: { '*': { 'text-align': [/^(left|right|center|justify)$/] } },
    allowedSchemes: ['http', 'https', 'mailto', 'tel'],
    allowedSchemesByTag: { img: ['http', 'https'] },
    allowProtocolRelative: false,
    transformTags: {
      a: (tagName, attribs) => ({ tagName, attribs: { ...attribs, ...(attribs.target === '_blank' ? { rel: 'noopener noreferrer' } : {}), ...(attribs.href && !isSafeHref(attribs.href) ? { href: '#' } : {}) } }),
    },
  });

export const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Valide les propriétés de chaque bloc selon sa définition et nettoie son HTML. */
export function cleanLayout(layout: Layout): Layout {
  return {
    sections: layout.sections.map((s) => ({
      ...s,
      // Les onglets se lisent dans les propriétés validées.
      blocks: dropOrphans(s.blocks.map((b) => {
        const def = getBlock(b.type);
        if (!def) throw new HttpError(400, 'Type de bloc inconnu : {type}', undefined, { type: b.type });
        const props = def.schema.parse(b.props) as Record<string, unknown>;
        // La copie qu'un bloc modèle figé transporte vient du navigateur : elle se nettoie comme le reste.
        const frozen = b.type === 'modele' ? (props.frozen as TemplateContent | null) : null;
        if (frozen) props.frozen = { ...frozen, layout: cleanLayout(frozen.layout) };
        for (const path of def.htmlProps ?? []) {
          const [key, sub] = path.split('.');
          if (!sub) props[key] = cleanHtml(String(props[key] ?? ''));
          else props[key] = (props[key] as Record<string, unknown>[]).map((item) => ({ ...item, [sub]: cleanHtml(String(item[sub] ?? '')) }));
        }
        const known = new Set(def.bindable?.map((p) => p.key));
        const binding = b.binding && def.bindable ? { ...b.binding, map: Object.fromEntries(Object.entries(b.binding.map).filter(([k]) => known.has(k))) } : null;
        return { ...b, props, binding };
      })),
    })),
  };
}

export function cleanEntryValues(type: ContentType, values: Record<string, unknown>) {
  const out = entryValuesSchema(type).parse(values) as Record<string, unknown>;
  for (const f of type.fields) if (f.type === 'richtext') out[f.key] = cleanHtml(String(out[f.key] ?? ''));
  return out;
}

/** Ne garde que les champs texte; le texte mis en forme est nettoyé comme l'original. */
export function cleanEntryTranslations(type: ContentType, translations: NonNullable<Entry['translations']>): Entry['translations'] {
  const kinds = new Map(type.fields.map((f) => [f.key, f.type]));
  return Object.fromEntries(
    Object.entries(translations).map(([lang, values]) => [
      lang,
      Object.fromEntries(Object.entries(values).filter(([k]) => ['text', 'textarea', 'richtext'].includes(kinds.get(k) ?? '')).map(([k, v]) => [k, kinds.get(k) === 'richtext' ? cleanHtml(v) : v])),
    ]),
  );
}
