import { imageProps } from '../util';
import { z } from 'zod';
import { zHref, zImage } from '@ologic/shared';
import { defineBlock } from '../types';

export const hero = defineBlock({
  type: 'hero',
  label: 'Bannière',
  icon: 'PanelTop',
  description: "Grand titre d'accueil avec image de fond et boutons",
  schema: z.object({
    text: z.string().max(500).default('Bienvenue'),
    level: z.enum(['1', '2']).default('1'),
    subtitle: z.string().max(1000).default(''),
    image: zImage.default(''),
    overlay: z.number().int().min(0).max(90).default(0),
    fullWidth: z.boolean().default(false),
    height: z.number().int().min(50).max(900).default(420),
    align: z.enum(['left', 'center']).default('center'),
    buttonLabel: z.string().max(100).default(''),
    buttonHref: zHref.default(''),
    button2Label: z.string().max(100).default(''),
    button2Href: zHref.default(''),
  }),
  defaults: { text: 'Bienvenue', level: '1', subtitle: 'Présentez votre activité en une phrase.', image: '', overlay: 0, fullWidth: false, height: 420, align: 'center', buttonLabel: '', buttonHref: '', button2Label: '', button2Href: '' },
  defaultSpan: 12,
  fields: [
    { key: 'text', label: 'Titre', kind: 'textarea' },
    { key: 'level', label: 'Niveau', kind: 'select', options: ['1', '2'].map((v) => ({ value: v, label: `Titre ${v}` })), help: 'Un seul titre 1 par page.' },
    { key: 'subtitle', label: 'Texte sous le titre', kind: 'textarea' },
    { key: 'image', label: 'Image de fond', kind: 'image' },
    { key: 'overlay', label: "Assombrir l'image (%)", kind: 'number', min: 0, max: 90, help: "Utile si l'image est claire : le texte est blanc." },
    { key: 'fullWidth', label: "Pleine largeur de l'écran", kind: 'toggle', help: 'Le bloc doit occuper les 12 colonnes.' },
    { key: 'height', label: 'Hauteur minimale (px)', kind: 'number', min: 50, max: 900 },
    { key: 'align', label: 'Alignement', kind: 'select', options: [{ value: 'left', label: 'À gauche' }, { value: 'center', label: 'Centré' }] },
    { key: 'buttonLabel', label: 'Texte du bouton principal', kind: 'text', help: 'Laissez vide pour ne pas afficher de bouton.' },
    { key: 'buttonHref', label: 'Lien du bouton principal', kind: 'link' },
    { key: 'button2Label', label: 'Texte du second bouton', kind: 'text' },
    { key: 'button2Href', label: 'Lien du second bouton', kind: 'link' },
  ],
  bindable: [
    { key: 'text', label: 'Titre', kind: 'text' },
    { key: 'subtitle', label: 'Texte sous le titre', kind: 'text' },
    { key: 'image', label: 'Image de fond', kind: 'image' },
    { key: 'buttonLabel', label: 'Texte du bouton principal', kind: 'text' },
    { key: 'buttonHref', label: 'Lien du bouton principal', kind: 'link' },
  ],
  render: ({ props, ctx, blockId }) => {
    const Tag = `h${props.level}` as 'h1';
    const anchor = ctx.headings.find((h) => h.blockId === blockId)?.anchor;
    return (
      <div className={`ol-hero ol-hero-${props.align}${props.image ? ' ol-hero-image' : ''}${props.fullWidth ? ' ol-hero-full' : ''}${props.height < 160 ? ' ol-hero-low' : ''}`} style={{ minHeight: props.height }}>
        {props.image && <img {...imageProps(ctx, props.image, '100vw')} alt="" />}
        {props.image && <div className="ol-hero-veil" style={{ opacity: props.overlay / 100 }} />}
        <Tag id={anchor}>{props.text}</Tag>
        {props.subtitle && <p className="ol-hero-lead">{props.subtitle}</p>}
        {(props.buttonLabel || props.button2Label) && (
          <div className="ol-hero-actions">
            {props.buttonLabel && <a className="ol-button ol-button-solid" href={props.buttonHref || '#'}>{props.buttonLabel}</a>}
            {props.button2Label && <a className="ol-button ol-button-outline" href={props.button2Href || '#'}>{props.button2Label}</a>}
          </div>
        )}
      </div>
    );
  },
});
