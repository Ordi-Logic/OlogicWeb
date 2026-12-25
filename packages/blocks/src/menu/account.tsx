import type { RenderContext } from '../types';

/** Icône de compte : `details` s'ouvre sans JavaScript; le script du site le referme au clic ailleurs. */
export function AccountMenu({ ctx }: { ctx: RenderContext }) {
  return (
    <details className="ol-account">
      <summary aria-label={ctx.viewer ? `Compte de ${ctx.viewer.name}` : 'Compte'} title="Compte">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="12" cy="8" r="4" />
          <path d="M4 21a8 8 0 0 1 16 0" />
        </svg>
      </summary>
      <div>
        {ctx.viewer ? (
          <>
            <p>{ctx.viewer.name}</p>
            <a href="/espace-membre">Mon profil</a>
            {ctx.viewer.staff && <a href="/admin/">Administration</a>}
            <form method="post" action="/espace-membre/deconnexion"><button type="submit" className="ol-link-button">Se déconnecter</button></form>
          </>
        ) : (
          <>
            <a href={`/espace-membre/connexion?suite=${encodeURIComponent(ctx.path)}`}>Se connecter</a>
            {ctx.canRegister && <a href="/espace-membre/inscription">Créer un compte</a>}
          </>
        )}
      </div>
    </details>
  );
}
