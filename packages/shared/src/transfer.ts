import { z } from 'zod';

export const FORMAT = 'ologicweb';
export const FORMAT_VERSION = 1;

/** Collections échangeables, dans l'ordre d'importation (les types avant leurs entrées). */
export const TRANSFER_COLLECTIONS = ['themes', 'categories', 'menus', 'forms', 'polls', 'contentTypes', 'entries', 'dataSources', 'blockTemplates', 'templates', 'posts', 'pages', 'products'] as const;
export type TransferCollection = (typeof TRANSFER_COLLECTIONS)[number];

const zDocs = z.array(z.record(z.string(), z.unknown())).max(20000).optional();
export const zExport = z.object({
  format: z.literal(FORMAT, "Ce fichier n'est pas un export OlogicWeb"),
  formatVersion: z.number().int().min(1).max(FORMAT_VERSION, 'Ce fichier provient d’une version plus récente du système'),
  scope: z.enum(['site', ...TRANSFER_COLLECTIONS]),
  exportedAt: z.string().default(''),
  data: z.object({
    settings: z.record(z.string(), z.unknown()).optional(),
    ...(Object.fromEntries(TRANSFER_COLLECTIONS.map((c) => [c, zDocs])) as Record<TransferCollection, typeof zDocs>),
    media: z.array(z.object({ _id: z.string(), filename: z.string().max(300), contentType: z.string(), data: z.base64(), folder: z.string().max(100).optional() })).max(5000).optional(),
  }),
});
export type ExportFile = z.infer<typeof zExport>;
export interface ImportPreview {
  scope: string;
  exportedAt: string;
  media: number;
  settings: boolean;
  collections: { name: TransferCollection; added: string[]; conflicts: string[]; identical: number }[];
}
