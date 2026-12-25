import { z } from 'zod';
import { zCss } from '@ologic/shared';
import { defineBlock } from '../types';

export const separator = defineBlock({
  type: 'separator',
  label: 'Séparateur',
  icon: 'Minus',
  description: 'Ligne ou espace vertical',
  schema: z.object({
    variant: z.enum(['solid', 'dashed', 'dotted', 'space']).default('solid'),
    thickness: z.number().int().min(1).max(20).default(1),
    height: z.number().int().min(0).max(400).default(32),
    color: zCss.default(''),
  }),
  defaults: { variant: 'solid', thickness: 1, height: 32, color: '' },
  defaultSpan: 12,
  fields: [
    { key: 'variant', label: 'Type', kind: 'select', options: [{ value: 'solid', label: 'Ligne pleine' }, { value: 'dashed', label: 'Tirets' }, { value: 'dotted', label: 'Points' }, { value: 'space', label: 'Espace vide' }] },
    { key: 'height', label: 'Hauteur totale (px)', kind: 'number', min: 0, max: 400 },
    { key: 'thickness', label: 'Épaisseur (px)', kind: 'number', min: 1, max: 20 },
    { key: 'color', label: 'Couleur', kind: 'color' },
  ],
  render: ({ props }) => (
    <div className="ol-separator" style={{ height: props.height }}>
      {props.variant !== 'space' && <hr style={{ borderTop: `${props.thickness}px ${props.variant} ${props.color || 'var(--border)'}` }} />}
    </div>
  ),
});
