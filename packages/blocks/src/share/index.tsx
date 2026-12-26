import { createT } from '@ologic/shared';
import { msg } from '@ologic/shared';
import { z } from 'zod';
import { defineBlock } from '../types';
import { Placeholder } from '../util';

const e = encodeURIComponent;

/** Logos dessinés sur place (grille de 24) : aucune image n'est chargée d'un autre site. */
const ICONS = {
  facebook: <path d="M24 12a12 12 0 1 0-13.9 11.9v-8.4H7.1V12h3V9.4c0-3 1.8-4.7 4.5-4.7 1.3 0 2.7.2 2.7.2v3h-1.5c-1.5 0-2 .9-2 1.9V12h3.4l-.5 3.5h-2.9v8.4A12 12 0 0 0 24 12z" />,
  x: <path d="M18.2 2h3.3l-7.2 8.3L22.8 22h-6.6l-5.2-6.8L5 22H1.7l7.7-8.8L1.3 2h6.8l4.7 6.2L18.2 2zm-1.2 18h1.8L7.1 3.9h-2L17 20z" />,
  linkedin: <path d="M20.4 20.5h-3.6v-5.6c0-1.3 0-3-1.8-3s-2.1 1.4-2.1 2.9v5.7H9.3V9h3.4v1.6h.1c.5-.9 1.6-1.9 3.4-1.9 3.6 0 4.3 2.4 4.3 5.5v6.3zM5.3 7.4a2.1 2.1 0 1 1 0-4.2 2.1 2.1 0 0 1 0 4.2zm1.8 13.1H3.6V9h3.5v11.5zM22.2 0H1.8C.8 0 0 .8 0 1.7v20.6c0 .9.8 1.7 1.8 1.7h20.4c1 0 1.8-.8 1.8-1.7V1.7C24 .8 23.2 0 22.2 0z" />,
  bluesky: <path d="M5.2 3.2C8 5.3 10.9 9.5 12 11.8c1.100-2.3 4-6.500 6.800-8.600 2-1.500 5.200-2.700 5.200 1 0 .8-.400 6.200-.700 7.100-.800 3.100-4 3.900-6.800 3.400 4.900.800 6.100 3.600 3.400 6.300-5.100 5.200-7.300-1.300-7.900-3l-.100-.300-.100.300c-.600 1.700-2.800 8.200-7.900 3-2.700-2.700-1.500-5.500 3.400-6.300-2.800.500-6-.300-6.800-3.400C.3 10.4 0 5 0 4.2c0-3.700 3.2-2.5 5.200-1z" />,
  whatsapp: <path d="M12 0a12 12 0 0 0-10.300 18L0 24l6.200-1.600A12 12 0 1 0 12 0zm0 21.800c-1.800 0-3.5-.5-5-1.400l-.4-.2-3.700 1 1-3.6-.2-.4A9.800 9.800 0 1 1 12 21.800zm5.400-7.3c-.3-.1-1.800-.9-2-1-.3-.1-.5-.1-.7.1l-.9 1.2c-.2.2-.4.2-.7.1-.3-.1-1.3-.5-2.400-1.500-.9-.8-1.500-1.800-1.700-2.100-.2-.3 0-.5.1-.6l.5-.5.3-.5c.1-.2 0-.4 0-.5l-.9-2.200c-.2-.6-.5-.5-.7-.5h-.6c-.2 0-.5.1-.8.4-.3.3-1 1-1 2.500s1.1 2.900 1.200 3.1c.1.2 2.100 3.200 5.100 4.500 1.800.8 2.500.8 3.400.7.500-.1 1.800-.7 2-1.4.200-.7.200-1.300.2-1.4-.1-.2-.3-.2-.6-.4z" />,
  email: <path d="M2 4h20a2 2 0 0 1 2 2v.4l-12 7.3L0 6.400V6a2 2 0 0 1 2-2zm22 4.700V18a2 2 0 0 1-2 2H2a2 2 0 0 1-2-2V8.700L12 16l12-7.300z" />,
  copy: <path fill="none" stroke="currentColor" strokeWidth="2.200" strokeLinecap="round" d="M10 13a5 5 0 0 0 7.500.5l3-3a5 5 0 0 0-7-7l-1.700 1.700M14 11a5 5 0 0 0-7.500-.5l-3 3a5 5 0 0 0 7 7l1.700-1.700" />,
};
const Icon = ({ name }: { name: keyof typeof ICONS }) => <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false">{ICONS[name]}</svg>;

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
    const t = createT(ctx.lang);
    const networks = NETWORKS.filter((n) => props[n.key]);
    if (!networks.length && !props.copy) return <Placeholder ctx={ctx} text={msg('Activez au moins un lien de partage dans le panneau Contenu')} />;
    return (
      <div className={`ol-share ol-share-${props.align}`}>
        {props.heading && <span className="ol-share-heading">{props.heading}</span>}
        <ul>
          {networks.map((n) => {
            // Dans l'éditeur, la page n'a pas encore d'adresse publique.
            const external = n.key !== 'email';
            return (
              <li key={n.key}>
                <a href={ctx.url ? n.href(ctx.url, ctx.title) : '#'} target={external ? '_blank' : undefined} rel={external ? 'noopener noreferrer' : undefined} aria-label={n.label} title={n.label}><Icon name={n.key} /></a>
              </li>
            );
          })}
          {props.copy && (
            <li className={`ol-share-copy${ctx.mode === 'edit' ? ' ol-share-preview' : ''}`}>
              <button type="button" data-copy={ctx.url} aria-label={t('Copier le lien')} title={t('Copier le lien')}><Icon name="copy" /></button>
              <span role="status" />
            </li>
          )}
        </ul>
      </div>
    );
  },
});
