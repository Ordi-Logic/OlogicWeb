import { localHref } from '../util';
import { createT } from '@ologic/shared';
import { z } from 'zod';
import { defineBlock } from '../types';

export const login = defineBlock({
  type: 'login',
  label: 'Connexion',
  icon: 'LogIn',
  description: 'Identification des membres du site',
  schema: z.object({
    display: z.enum(['form', 'link']).default('form'),
    title: z.string().max(200).default('Espace membre'),
    next: z.string().max(2000).default(''),
    align: z.enum(['left', 'center', 'right']).default('left'),
  }),
  defaults: { display: 'form', title: 'Espace membre', next: '', align: 'left' },
  defaultSpan: 4,
  fields: [
    { key: 'display', label: 'Présentation', kind: 'select', options: [{ value: 'form', label: 'Formulaire' }, { value: 'link', label: 'Lien seulement' }] },
    { key: 'title', label: 'Titre', kind: 'text', when: { key: 'display', is: 'form' } },
    { key: 'next', label: 'Page après la connexion', kind: 'link', help: 'Vide : la personne reste sur la page en cours.' },
    { key: 'align', label: 'Alignement', kind: 'select', options: [{ value: 'left', label: 'Gauche' }, { value: 'center', label: 'Centre' }, { value: 'right', label: 'Droite' }] },
  ],
  render: ({ props, ctx, blockId }) => {
    const t = createT(ctx.lang);
    const next = props.next.startsWith('/') ? props.next : ctx.path;
    const className = `ol-login ol-login-${props.display} ol-login-${props.align}`;
    if (ctx.viewer)
      return (
        <div className={className}>
          <span>{t('Bonjour {name}', { name: ctx.viewer.name })}</span>
          <a href={localHref(ctx, '/espace-membre')}>{t('Mon compte')}</a>
          <form method="post" action={localHref(ctx, '/espace-membre/deconnexion')}><button type="submit" className="ol-link-button">{t('Se déconnecter')}</button></form>
        </div>
      );
    if (props.display === 'link') return <div className={className}><a href={localHref(ctx, `/espace-membre/connexion?suite=${encodeURIComponent(next)}`)}>{t('Se connecter')}</a></div>;
    return (
      <div className={className}>
        {props.title && <p className="ol-login-title">{props.title}</p>}
        <form className="ol-member" method="post" action={localHref(ctx, '/espace-membre/connexion')}>
          <input type="hidden" name="suite" value={next} />
          <div className="ol-field">
            <label htmlFor={`${blockId}-email`}>{t('Courriel')}</label>
            <input id={`${blockId}-email`} name="email" type="email" autoComplete="username" required />
          </div>
          <div className="ol-field">
            <label htmlFor={`${blockId}-password`}>{t('Mot de passe')}</label>
            <input id={`${blockId}-password`} name="password" type="password" autoComplete="current-password" required />
          </div>
          <button type="submit" className="ol-button ol-button-solid">{t('Se connecter')}</button>
        </form>
        {ctx.canReset && <p><a href={localHref(ctx, '/espace-membre/mot-de-passe')}>{t('Mot de passe oublié')}</a></p>}
        {ctx.canRegister && <p><a href={localHref(ctx, '/espace-membre/inscription')}>{t('Créer un compte')}</a></p>}
      </div>
    );
  },
});
