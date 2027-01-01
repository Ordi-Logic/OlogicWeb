import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import type { FullBackupStatus } from '@ologic/shared';
import { api, useCan } from '../api';
import { Button, fmtDate } from '../ui';
import { tr } from '../i18n';
import { local } from '../storage';

const HIDDEN = 'ologic-sans-copie';

/** Pour les administrateurs : la copie complète automatique est en panne, ou n'est pas configurée. */
export function BackupAlert() {
  const admin = useCan('admin');
  const { data } = useQuery({ queryKey: ['full-backup'], queryFn: () => api.get<FullBackupStatus>('/api/full-backup'), enabled: admin, refetchInterval: 5 * 60_000 });
  const [hidden, setHidden] = useState(() => local.get(HIDDEN) === '1');
  if (!data) return null;
  if (data.problem)
    return (
      <div className="banner banner-error backup-alert" role="alert">
        <span>
          {data.problem === 'failed' ? tr('La copie complète automatique a échoué : {reason}', { reason: data.error ?? '' }) : tr('La copie complète automatique ne se fait plus.')}{' '}
          {data.lastAt ? tr('Dernière copie réussie : {date}', { date: fmtDate(data.lastAt) }) : tr('Aucune copie n’a encore réussi.')}
        </span>
        <Link to="/transfert">{tr('Voir')}</Link>
      </div>
    );
  if (data.enabled || hidden) return null;
  return (
    <div className="banner backup-alert">
      <span>{tr('Aucune copie complète automatique n’est configurée.')} <Link to="/transfert">{tr('En savoir plus')}</Link></span>
      <Button variant="ghost" onClick={() => { local.set(HIDDEN, '1'); setHidden(true); }}>{tr('Masquer')}</Button>
    </div>
  );
}
