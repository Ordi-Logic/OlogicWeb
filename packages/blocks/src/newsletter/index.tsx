import { createT, msg } from '@ologic/shared';
import { z } from 'zod';
import { defineBlock } from '../types';
import { localHref, Placeholder } from '../util';

export const newsletter = defineBlock({
  type: 'newsletter',
  label: 'Infolettre',
  icon: 'Mail',
  description: 'Inscription des visiteurs à l’infolettre (Pro)',
  schema: z.object({
    title: z.string().max(200).default(''),
    text: z.string().max(1000).default(''),
  }),
  defaults: { title: 'Infolettre', text: 'Recevez nos nouvelles par courriel.' },
  defaultSpan: 6,
  fields: [
    { key: 'title', label: 'Titre', kind: 'text' },
    { key: 'text', label: 'Texte', kind: 'textarea' },
  ],
  render: ({ props, ctx, blockId }) => {
    // Sans Pro, serveur SMTP ou PUBLIC_URL, un abonnement n'aboutirait pas.
    if (!ctx.canSubscribe && ctx.mode !== 'edit') return null;
    const t = createT(ctx.lang);
    const action = localHref(ctx, '/courriels/abonnement');
    return (
      <>
        {!ctx.canSubscribe && <Placeholder ctx={ctx} text={msg('Masqué sur le site : il faut la licence Pro, un serveur SMTP et l’adresse publique du site')} />}
        <div className="ol-newsletter">
          {props.title && <p className="ol-newsletter-title">{props.title}</p>}
          {props.text && <p>{props.text}</p>}
          <form className="ol-form" method="post" action={action} data-captcha={`${action}/captcha`}>
            <div className="ol-hp" aria-hidden="true"><label>{t('Ne pas remplir')} <input type="text" name="_site_web" tabIndex={-1} autoComplete="off" /></label></div>
            <div className="ol-field"><label htmlFor={`${blockId}-email`}>{t('Courriel')}</label><input id={`${blockId}-email`} name="email" type="email" autoComplete="email" required /></div>
            <p className="ol-field ol-nojs">{t('Ce formulaire nécessite JavaScript.')}</p>
            <p className="ol-form-status" role="status" />
            <button type="submit" className="ol-button ol-button-solid">{t('M’abonner')}</button>
          </form>
        </div>
      </>
    );
  },
});
