import { Link } from 'react-router';
import type { LicenseStatus, ProFeature } from '@ologic/shared';
import { useApi, useCan } from '../api';
import { tr } from '../i18n';

/** Vrai quand la fonction demande le Pro. Faux pendant le chargement : le serveur reste juge. */
export function useLocked(feature: ProFeature): boolean {
  const { data } = useApi<LicenseStatus>('license');
  return Boolean(data?.enforced && !data.features.includes(feature));
}

export function ProNotice({ feature }: { feature: ProFeature }) {
  const locked = useLocked(feature);
  const admin = useCan('admin');
  if (!locked) return null;
  return (
    <p className="hint" role="status">
      <span className="tag tag-warn">Pro</span> {tr('Cette fonction demande OlogicWeb Pro. Ce qui existe est conservé.')} {admin && <Link to="/licence">{tr('Voir la licence')}</Link>}
    </p>
  );
}
