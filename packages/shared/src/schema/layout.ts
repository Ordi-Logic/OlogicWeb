import { z } from 'zod';
import { zCss, zId, zImage, zVisibility } from './common';

export const GRID_COLUMNS = 12;
export const DEVICES = ['desktop', 'tablet', 'mobile'] as const;
export type Device = (typeof DEVICES)[number];
/** Écrans où le site ne montre pas l'élément; absent : visible partout. */
const zHideOn = z.array(z.enum(DEVICES)).max(DEVICES.length).optional();

export const zPlacement = z
  .object({
    col: z.number().int().min(1).max(12),
    span: z.number().int().min(1).max(12),
    row: z.number().int().min(1).max(500),
    rowSpan: z.number().int().min(1).max(50),
  })
  .refine((p) => p.col + p.span <= GRID_COLUMNS + 1, 'Le bloc dépasse la grille');
export type Placement = z.infer<typeof zPlacement>;

const zBox = z.object({ top: zCss, right: zCss, bottom: zCss, left: zCss }).partial();
export type Box = z.infer<typeof zBox>;

export const zStyle = z
  .object({
    margin: zBox,
    padding: zBox,
    width: zCss,
    maxWidth: zCss,
    minHeight: zCss,
    maxHeight: zCss,
    gap: zCss,
    textAlign: z.enum(['', 'left', 'center', 'right', 'justify']),
    justifySelf: z.enum(['', 'start', 'center', 'end', 'stretch']),
    alignSelf: z.enum(['', 'start', 'center', 'end', 'stretch']),
    color: zCss,
    background: zCss,
    backgroundImage: zImage,
    fontSize: zCss,
    borderWidth: zCss,
    borderColor: zCss,
    borderRadius: zCss,
    boxShadow: zCss,
  })
  .partial();
export type Style = z.infer<typeof zStyle>;

export const zResponsiveStyle = z.object({ desktop: zStyle, tablet: zStyle, mobile: zStyle }).partial();
export type ResponsiveStyle = z.infer<typeof zResponsiveStyle>;

export const FIELD_PATH_RE = /^[\p{L}\p{N}_-]+(\.[\p{L}\p{N}_-]+)*$/u;
const zPath = z.string().max(200).regex(FIELD_PATH_RE, 'Champ invalide');

export const FILTER_OPS = ['eq', 'ne', 'contains', 'gt', 'lt'] as const;
export const zBinding = z.object({
  kind: z.enum(['collection', 'api']),
  sourceId: zId,
  filters: z.array(z.object({ field: zPath, op: z.enum(FILTER_OPS), value: z.string().max(500) })).max(10).default([]),
  sort: z.object({ field: zPath, dir: z.enum(['asc', 'desc']) }).nullable().default(null),
  limit: z.number().int().min(1).max(1000).default(12),
  /** propriété du bloc -> champ de la source */
  map: z.record(z.string(), z.union([zPath, z.literal('')])).default({}),
});
export type Binding = z.infer<typeof zBinding>;

/** Onglet d'un bloc Onglets qui contient le bloc; absent : le bloc est directement dans la section. */
export const zParent = z.object({ id: zId, tab: zId });
export type Parent = z.infer<typeof zParent>;

export const zBlock = z.object({
  id: zId,
  parent: zParent.optional(),
  type: z.string().max(40),
  props: z.record(z.string(), z.unknown()).default({}),
  style: zResponsiveStyle.default({}),
  css: z.string().max(20000).default(''),
  binding: zBinding.nullable().default(null),
  visibility: zVisibility,
  hideOn: zHideOn,
  layout: z.object({ desktop: zPlacement, tablet: zPlacement.optional(), mobile: zPlacement.optional() }),
});
/** `inner` : contenu déplié d'un bloc modèle, calculé à l'affichage et jamais enregistré. */
export type Block = z.infer<typeof zBlock> & { inner?: Layout };

export const zSection = z.object({
  id: zId,
  name: z.string().max(100).default(''),
  /** Emplacements proposés par la grille de départ; ils guident l'éditeur seulement. */
  zones: z.array(zPlacement).max(50).default([]),
  width: z.enum(['contained', 'full']).default('contained'),
  visibility: zVisibility,
  hideOn: zHideOn,
  /** Présent : les visiteurs ouvrent et ferment la section en cliquant son titre. */
  collapse: z.object({ title: z.string().max(200).default(''), open: z.boolean().default(false) }).optional(),
  style: zResponsiveStyle.default({}),
  blocks: z.array(zBlock).max(200).default([]),
});
export type Section = Omit<z.infer<typeof zSection>, 'blocks'> & { blocks: Block[] };

export const zLayout = z.object({ sections: z.array(zSection).max(100).default([]) }).superRefine((l, ctx) => {
  const seen = new Set<string>();
  for (const s of l.sections)
    for (const id of [s.id, ...s.blocks.map((b) => b.id)]) {
      if (seen.has(id)) ctx.addIssue({ code: 'custom', message: `Identifiant en double : ${id}` });
      seen.add(id);
    }
});
export type Layout = { sections: Section[] };

/** Tous les blocs d'une mise en page, y compris ceux des blocs modèles dépliés. */
export const allBlocks = (layout: Layout): Block[] => layout.sections.flatMap((s) => s.blocks.flatMap((b) => (b.inner ? [b, ...allBlocks(b.inner)] : [b])));
