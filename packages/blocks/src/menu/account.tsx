import { createT } from '@ologic/shared';
import type { RenderContext } from '../types';
import { localHref } from '../util';

/** Icône de compte : `details` s'ouvre sans JavaScript; le script du site le referme au clic ailleurs. */
export function AccountMenu({ ctx }: { ctx: RenderContext }) {
  const t = createT(ctx.lang);
  return (
    <details className="ol-account">
      <summary aria-label={ctx.viewer ? t('Compte de {name}', { name: ctx.viewer.name }) : t('Compte')} title={t('Compte')}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="12" cy="8" r="4" />
          <path d="M4 21a8 8 0 0 1 16 0" />
        </svg>
      </summary>
      <div>
        {ctx.viewer ? (
          <>
            <p>{ctx.viewer.name}</p>
            <a href={localHref(ctx, '/espace-membre')}>{t('Mon profil')}</a>
            {ctx.viewer.staff && <a href="/admin/">{t('Administration')}</a>}
            <form method="post" action={localHref(ctx, '/espace-membre/deconnexion')}><button type="submit" className="ol-link-button">{t('Se déconnecter')}</button></form>
          </>
        ) : (
          <>
            <a href={localHref(ctx, `/espace-membre/connexion?suite=${encodeURIComponent(ctx.path)}`)}>{t('Se connecter')}</a>
            {ctx.canReset && <a href={localHref(ctx, '/espace-membre/mot-de-passe')}>{t('Mot de passe oublié')}</a>}
            {ctx.canRegister && <a href={localHref(ctx, '/espace-membre/inscription')}>{t('Créer un compte')}</a>}
          </>
        )}
      </div>
    </details>
  );
}
