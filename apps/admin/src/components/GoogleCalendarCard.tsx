import { useState } from 'react';
import type { CalendarStatus } from '@ologic/shared';
import { api, useAction, useApi } from '../api';
import { Button, confirmAction, fmtDate, Loader, showError, TextField, toast } from '../ui';
import { tr } from '../i18n';
import { ProNotice } from './ProNotice';

export function GoogleCalendarCard() {
  const status = useApi<CalendarStatus>('google-calendar');
  return (
    <section className="card narrow">
      <h2>{tr('Google Agenda')}</h2>
      <ProNotice feature="google-calendar" />
      <p>{tr('Les événements de l’agenda deviennent des activités, inscriptions fermées : ouvrez-les une à une dans « Activités ». Rien n’est écrit dans Google.')}</p>
      <p className="hint">{tr('Tous les événements non privés de l’agenda paraissent sur le site.')}</p>
      <Loader query={status}>{() => <CalendarForm status={status.data!} />}</Loader>
    </section>
  );
}

function CalendarForm({ status: { configured, lastSync, error, result } }: { status: CalendarStatus }) {
  const [url, setUrl] = useState('');
  const save = useAction((value: string) => api.put<CalendarStatus>('/api/google-calendar', { url: value }), 'google-calendar', 'activities', 'registrations');
  const sync = useAction(() => api.post<CalendarStatus>('/api/google-calendar/sync'), 'google-calendar', 'activities', 'registrations');
  const remove = useAction(() => api.del('/api/google-calendar'), 'google-calendar', 'activities');
  const done = (s: CalendarStatus) => { if (!s.error) toast(tr('Agenda synchronisé')); };
  return (
    <>
      <TextField label={tr('Adresse secrète au format iCal')} type="password" autoComplete="off" value={url} onChange={setUrl}
        help={configured ? tr('Enregistrée. Collez une nouvelle adresse pour la remplacer.') : tr('Dans Google Agenda : Paramètres de l’agenda, « Intégrer l’agenda ».')} />
      {lastSync && <p>{tr('Dernière synchronisation : {date}', { date: fmtDate(lastSync) })}</p>}
      {result && <p className="hint">{tr('Créées : {created} · modifiées : {updated} · retirées : {removed}', { ...result })}</p>}
      {error && <p role="alert">{error}</p>}
      <div className="row">
        <Button variant="primary" busy={save.isPending} disabled={!url.trim()} onClick={() => save.mutate(url, { onSuccess: (s) => { setUrl(''); done(s); }, onError: showError })}>{configured ? tr('Remplacer') : tr('Connecter')}</Button>
        {configured && <Button busy={sync.isPending} onClick={() => sync.mutate(undefined, { onSuccess: done, onError: showError })}>{tr('Synchroniser maintenant')}</Button>}
        {configured && <Button variant="ghost" busy={remove.isPending} onClick={async () => { if (await confirmAction({ title: tr('Retirer cet agenda?'), text: tr('Les activités importées restent et redeviennent modifiables. Celles qui sont annulées le restent.'), action: tr('Retirer'), danger: true })) remove.mutate(undefined, { onError: showError }); }}>{tr('Retirer')}</Button>}
      </div>
    </>
  );
}
