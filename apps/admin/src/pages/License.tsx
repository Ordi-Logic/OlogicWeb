import { useState } from 'react';
import type { LicenseStatus } from '@ologic/shared';
import { api, useAction, useApi } from '../api';
import { Button, confirmAction, fmtDate, Loader, PageHead, showError, TextArea, Toggle, toast } from '../ui';
import { tr } from '../i18n';

const EDITIONS = { community: 'Community', pro: 'Pro', grace: tr('Pro (à renouveler)') };

export function License() {
  const status = useApi<LicenseStatus>('license');
  return (
    <>
      <PageHead title={tr('Licence')} intro={tr('La licence est vérifiée sur ce serveur, même sans Internet.')} />
      <Loader query={status}>{() => <Details status={status.data!} />}</Loader>
    </>
  );
}

function Details({ status: s }: { status: LicenseStatus }) {
  const [key, setKey] = useState('');
  const save = useAction((value: string) => api.put<LicenseStatus>('/api/license', { key: value }), 'license');
  const remove = useAction(() => api.del('/api/license'), 'license');
  const check = useAction(() => api.post<LicenseStatus>('/api/license/checkin'), 'license');
  const telemetry = useAction((enabled: boolean) => api.put<LicenseStatus>('/api/license/telemetry', { enabled }), 'license');
  const copy = () => navigator.clipboard.writeText(s.instanceId!).then(() => toast(tr('Identifiant copié')), showError);
  return (
    <>
      <section className="card narrow">
        <h2>{tr('Édition : {name}', { name: EDITIONS[s.edition] })}</h2>
        {!s.enforced && <p className="hint">{tr('Cette version ne vérifie pas encore les licences : toutes les fonctions sont ouvertes.')}</p>}
        {s.licensedTo && <p>{tr('Titulaire : {name}', { name: s.licensedTo })}</p>}
        {s.expiresAt && <p>{tr('Échéance : {date}', { date: fmtDate(s.expiresAt) })}</p>}
        {s.supportUntil && <p>{tr('Mises à jour et soutien inclus jusqu’au {date}', { date: fmtDate(s.supportUntil) })}</p>}
        {s.reason === 'expired' && <p role="alert">{tr('La licence est expirée.')}</p>}
        {s.reason === 'version' && <p role="alert">{tr('Cette version a été publiée après la fin des mises à jour incluses. Renouvelez la licence, ou revenez à une version antérieure.')}</p>}
        {s.enforced && (
          <>
            <TextArea label={tr('Clé de licence')} value={key} onChange={setKey} help={s.hasKey ? tr('Une clé est enregistrée. Collez-en une autre pour la remplacer.') : undefined} />
            <div className="row">
              <Button variant="primary" busy={save.isPending} disabled={!key.trim()} onClick={() => save.mutate(key, { onSuccess: () => { setKey(''); toast(tr('Licence enregistrée')); }, onError: showError })}>{tr('Enregistrer')}</Button>
              {s.hasKey && <Button variant="ghost" busy={remove.isPending} onClick={async () => { if (await confirmAction({ title: tr('Retirer la licence?'), text: tr('Les fonctions Pro seront verrouillées. Rien n’est effacé.'), action: tr('Retirer'), danger: true })) remove.mutate(undefined, { onError: showError }); }}>{tr('Retirer')}</Button>}
            </div>
          </>
        )}
      </section>
      <section className="card narrow">
        <h2>{tr('Lien avec Ordi-Logic')}</h2>
        <p>{tr('Identifiant de cette installation, à fournir pour recevoir une licence en ligne :')} <code>{s.instanceId}</code></p>
        <Button onClick={copy}>{tr('Copier')}</Button>
        <p>{tr('Sont envoyés chaque jour : cet identifiant, la version, le type d’installation, le processeur, la mémoire, le système et la clé de licence. Ni nom, ni courriel, ni adresse du site, ni contenu. Le serveur voit l’adresse IP d’envoi.')}</p>
        <Toggle label={tr('Envoyer ces données')} checked={s.telemetry!} disabled={s.telemetryLocked} onChange={(enabled) => telemetry.mutate(enabled, { onError: showError })} />
        {s.telemetryLocked && <p className="hint">{tr('L’envoi est désactivé sur le serveur (TELEMETRY=false)')}</p>}
        {s.lastCheckin && <p>{tr('Dernier envoi réussi : {date}', { date: fmtDate(s.lastCheckin) })}</p>}
        {s.checkinFailed && <p role="alert">{tr('Le serveur de licences n’a pas pu être joint. La licence en place n’est pas touchée.')}</p>}
        {!s.telemetryLocked && <Button busy={check.isPending} onClick={() => check.mutate(undefined, { onSuccess: (n) => (n.checkinFailed ? showError(tr('Le serveur de licences n’a pas pu être joint. La licence en place n’est pas touchée.')) : toast(tr('Envoi effectué'))), onError: showError })}>{tr('Vérifier maintenant')}</Button>}
      </section>
    </>
  );
}
