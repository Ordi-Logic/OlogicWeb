import { z } from 'zod';
import { defineBlock } from '../types';
import { Placeholder } from '../util';

const e = encodeURIComponent;

/** Adresses de partage publiques : aucun script ni traceur des réseaux n'est chargé sur le site. */
const NETWORKS = [
  { key: 'facebook', label: 'Facebook', href: (url: string) => `https://www.facebook.com/sharer/sharer.php?u=${e(url)}` },
  { key: 'x', label: 'X', href: (url: string, title: string) => `https://twitter.com/intent/tweet?url=${e(url)}&text=${e(title)}` },
  { key: 'linkedin', label: 'LinkedIn', href: (url: string) => `https://www.linkedin.com/sharing/share-offsite/?url=${e(url)}` },
  { key: 'bluesky', label: 'Bluesky', href: (url: string, title: string) => `https://bsky.app/intent/compose?text=${e(`${title} ${url}`)}` },
  { key: 'whatsapp', label: 'WhatsApp', href: (url: string, title: string) => `https://wa.me/?text=${e(`${title} ${url}`)}` },
  { key: 'email', label: 'Courriel', href: (url: string, title: string) => `mailto:?subject=${e(title)}&body=${e(url)}` },
] as const;

export const share = defineBlock({
  type: 'share',
  label: 'Partage',
  icon: 'Share2',
  description: 'Liens pour partager la page sur les réseaux sociaux',
  schema: z.object({
    heading: z.string().max(100).default('Partager'),
    facebook: z.boolean().default(true),
    x: z.boolean().default(true),
    linkedin: z.boolean().default(true),
    bluesky: z.boolean().default(false),
    whatsapp: z.boolean().default(false),
    email: z.boolean().default(true),
    copy: z.boolean().default(true),
    align: z.enum(['left', 'center', 'right']).default('left'),
  }),
  defaults: { heading: 'Partager', facebook: true, x: true, linkedin: true, bluesky: false, whatsapp: false, email: true, copy: true, align: 'left' },
  defaultSpan: 12,
  fields: [
    { key: 'heading', label: 'Intitulé', kind: 'text' },
    ...NETWORKS.map((n) => ({ key: n.key, label: n.label, kind: 'toggle' as const })),
    { key: 'copy', label: 'Copier le lien', kind: 'toggle' },
    { key: 'align', label: 'Alignement', kind: 'select', options: [{ value: 'left', label: 'À gauche' }, { value: 'center', label: 'Centré' }, { value: 'right', label: 'À droite' }] },
  ],
  render: ({ props, ctx }) => {
    const networks = NETWORKS.filter((n) => props[n.key]);
    if (!networks.length && !props.copy) return <Placeholder ctx={ctx}>Activez au moins un lien de partage dans le panneau Contenu</Placeholder>;
    return (
      <div className={`ol-share ol-share-${props.align}`}>
        {props.heading && <span className="ol-share-heading">{props.heading}</span>}
        <ul>
          {networks.map((n) => {
            // Dans l'éditeur, la page n'a pas encore d'adresse publique.
            const external = n.key !== 'email';
            return (
              <li key={n.key}>
                <a href={ctx.url ? n.href(ctx.url, ctx.title) : '#'} target={external ? '_blank' : undefined} rel={external ? 'noopener noreferrer' : undefined}>{n.label}</a>
              </li>
            );
          })}
          {props.copy && (
            <li className={`ol-share-copy${ctx.mode === 'edit' ? ' ol-share-preview' : ''}`}>
              <button type="button" data-copy={ctx.url}>Copier le lien</button>
              <span role="status" />
            </li>
          )}
        </ul>
      </div>
    );
  },
});
