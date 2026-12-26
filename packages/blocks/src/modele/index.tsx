import { z } from 'zod';
import { zId, zTemplateContent } from '@ologic/shared';
import { defineBlock } from '../types';

/** Instance d'un bloc modèle. Son contenu est déplié par `expandLayout` et affiché par `LayoutView`. */
export const modele = defineBlock({
  type: 'modele',
  label: 'Bloc modèle',
  icon: 'Box',
  description: 'Un format réutilisable, avec des champs à remplir',
  schema: z.object({
    templateId: z.union([zId, z.literal('')]).default(''),
    values: z.record(z.string().max(41), z.string().max(5000)).default({}),
    /** Copie du modèle pour un bloc qui ne le suit pas. */
    frozen: zTemplateContent.nullable().default(null),
  }),
  defaults: { templateId: '', values: {}, frozen: null },
  defaultSpan: 12,
  fields: [],
  render: () => null,
});
