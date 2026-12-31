import { createT } from '@ologic/shared';
import { msg } from '@ologic/shared';
import { z } from 'zod';
import { defineBlock } from '../types';
import { Placeholder } from '../util';
import { mapLinks, parsePosition } from './parse';

export const map = defineBlock({
  type: 'map',
  label: 'Carte et coordonnées',
  icon: 'MapPin',
  description: 'Adresse, plan, horaires et contact',
  schema: z.object({
    address: z.string().max(500).default(''),
    position: z.string().max(500).default(''),
    zoom: z.number().int().min(3).max(19).default(16),
    directions: z.boolean().default(true),
    autoLoad: z.boolean().default(false),
    phone: z.string().max(100).default(''),
    email: z.string().max(200).default(''),
    hours: z.string().max(2000).default(''),
  }),
  defaults: { address: '', position: '', zoom: 16, directions: true, autoLoad: false, phone: '', email: '', hours: '' },
  defaultSpan: 6,
  fields: [
    { key: 'address', label: 'Adresse', kind: 'textarea' },
    { key: 'position', label: 'Position sur la carte', kind: 'text', help: 'Latitude et longitude (ex. : 45.5017, -73.5673) ou adresse openstreetmap.org. Vide : pas de carte.' },
    { key: 'zoom', label: 'Zoom de la carte', kind: 'number', min: 3, max: 19 },
    { key: 'autoLoad', label: 'Afficher le plan automatiquement', kind: 'toggle', help: 'Chaque visiteur contacte OpenStreetMap sans avoir cliqué.' },
    { key: 'directions', label: 'Lien « Itinéraire »', kind: 'toggle' },
    { key: 'phone', label: 'Téléphone', kind: 'text' },
    { key: 'email', label: 'Courriel', kind: 'text' },
    { key: 'hours', label: 'Horaires', kind: 'textarea' },
  ],
  bindable: [
    { key: 'address', label: 'Adresse', kind: 'text' },
    { key: 'position', label: 'Position sur la carte', kind: 'text' },
    { key: 'phone', label: 'Téléphone', kind: 'text' },
    { key: 'email', label: 'Courriel', kind: 'text' },
    { key: 'hours', label: 'Horaires', kind: 'text' },
  ],
  render: ({ props, ctx }) => {
    const t = createT(ctx.lang);
    const position = parsePosition(props.position);
    const links = position && mapLinks(position, props.zoom);
    if (!links && !props.address && !props.phone && !props.email && !props.hours)
      return <Placeholder ctx={ctx} text={props.position ? msg('Position non reconnue') : msg("Indiquez l'adresse et la position dans le panneau Contenu")} />;
    const title = `Carte : ${props.address.replace(/\s+/g, ' ').trim() || props.position}`;
    return (
      <div className="ol-map">
        {links ? (
          <div className="ol-map-frame">
            {props.autoLoad ? (
              // Dans l'éditeur, le plan laisse passer les clics pour que le bloc reste sélectionnable.
              <iframe src={links.embed} title={title} loading="lazy" style={ctx.mode === 'edit' ? { pointerEvents: 'none' } : undefined} />
            ) : (
              <a className="ol-map-show" href={links.page} data-embed={links.embed} data-title={title}>
                <span className="ol-map-button">{t('Afficher la carte')}</span>
                <small>{t('Fournie par OpenStreetMap')}</small>
              </a>
            )}
          </div>
        ) : (
          props.position && <Placeholder ctx={ctx} text={msg('Position non reconnue')} />
        )}
        {props.address && <address>{props.address}</address>}
        {links && props.directions && <p><a href={links.directions}>{t('Itinéraire')}</a></p>}
        {(props.phone || props.email) && (
          <p>
            {props.phone && <a href={`tel:${props.phone.replace(/[^\d+]/g, '')}`}>{props.phone}</a>}
            {props.phone && props.email && <br />}
            {props.email && (/^[^\s@?&]+@[^\s@?&]+$/.test(props.email) ? <a href={`mailto:${props.email}`}>{props.email}</a> : props.email)}
          </p>
        )}
        {props.hours && <p className="ol-map-hours">{props.hours}</p>}
      </div>
    );
  },
});
