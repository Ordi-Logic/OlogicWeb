import { effectiveRoles, isStaff, normalizeRoles, ROLE_CHILDREN, ROLE_LABELS, type Role } from '@ologic/shared';
import { tr } from '../i18n';

const ROLE_HELP: Record<Role, string> = {
  admin: tr('Accès à tout : en plus des trois modules, les utilisateurs, les thèmes, les réglages, les données et les imports.'),
  web: tr('Crée, modifie et publie le contenu du site. Voit les réponses aux formulaires.'),
  lecture: tr('Consulte l\'administration sans rien modifier.'),
  boutique: tr('Produits, commandes, rapports, codes promo, réglages et paiements de la boutique.'),
  remise: tr('Bénévole : note la remise des billets et encaisse à la porte.'),
  activites: tr('Activités, inscriptions et rapports de présence.'),
  presences: tr('Bénévole : note les présences.'),
  membre: tr('Voit le contenu réservé du site. Aucun accès à l\'administration.'),
};

/** Les rôles en arbre, repliés sous le résumé du choix : en cocher un coche et verrouille ceux qu'il inclut. */
export function RoleTree({ value, onChange }: { value: Role[]; onChange: (roles: Role[]) => void }) {
  const effective = effectiveRoles(value);
  const node = (role: Role) => {
    const included = effective.has(role) && !value.includes(role);
    const toggle = (on: boolean) => {
      if (!on) onChange(value.filter((r) => r !== role));
      else onChange(role === 'membre' ? ['membre'] : normalizeRoles([...(isStaff(value) ? value : []), role]));
    };
    return (
      <li key={role}>
        <label className="toggle"><input type="checkbox" checked={effective.has(role)} disabled={included} aria-describedby={`role-${role}`} onChange={(e) => toggle(e.target.checked)} /> {tr(ROLE_LABELS[role])}</label>
        {included && <span className="tag">{tr('Inclus')}</span>}
        <p className="hint" id={`role-${role}`}>{ROLE_HELP[role]}</p>
        {ROLE_CHILDREN[role] && <ul>{ROLE_CHILDREN[role].map(node)}</ul>}
      </li>
    );
  };
  return (
    <fieldset className="role-tree">
      <legend>{tr('Rôles')}</legend>
      <details>
        <summary>{value.map((r) => tr(ROLE_LABELS[r])).join(', ') || tr('Aucun rôle')}</summary>
        <ul>{node('admin')}{node('membre')}</ul>
      </details>
    </fieldset>
  );
}
