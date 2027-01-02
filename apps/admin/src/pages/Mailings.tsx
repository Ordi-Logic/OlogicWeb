import { useMutation } from '@tanstack/react-query';
import { Download, Send, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { Activity, Mailing, MailingAudience, MailingStatus, Post, Subscriber } from '@ologic/shared';
import { api, queryClient, useAction, useApi } from '../api';
import { Button, confirmAction, download, Empty, fmtDate, Loader, PageHead, SelectField, showError, TextArea, TextField, toast } from '../ui';
import { tr } from '../i18n';
import { ProNotice } from '../components/ProNotice';

const STATUS: Record<MailingStatus, string> = { sending: tr('En cours'), stopped: tr('Arrêté'), done: tr('Terminé') };

/** Les deux listes, sinon l'identifiant d'une activité. */
const audienceOf = (to: string): MailingAudience => (to === 'members' || to === 'subscribers' ? { type: to } : { type: 'activity', activityId: to });
const audienceLabel = (m: Mailing) =>
  m.audience.type === 'members' ? tr('Tous les membres actifs') : m.audience.type === 'subscribers' ? tr('Abonnés à l’infolettre') : tr('Inscrits : {name}', { name: m.activityTitle ?? '' });

function Subscribers() {
  const list = useApi<Subscriber[]>('subscribers');
  const remove = useAction((email: string) => api.del(`/api/subscribers/${encodeURIComponent(email)}`), 'subscribers');
  const ask = async (email: string) => {
    if (await confirmAction({ title: tr('Retirer {name}?', { name: email }), text: tr('Cette adresse ne recevra plus l’infolettre. La personne pourra s’abonner de nouveau.'), action: tr('Retirer'), danger: true })) remove.mutate(email, { onError: showError });
  };
  return (
    <>
      <h2>{tr('Abonnés à l’infolettre')}</h2>
      <p className="hint">{tr('Les visiteurs s’abonnent avec le bloc « Infolettre ».')}</p>
      <Loader query={list}>
        {() => !list.data!.length ? <Empty>{tr('Aucun abonné.')}</Empty> : (
          <>
            <p><Button icon={<Download size={15} />} onClick={() => download('/api/subscribers.csv')}>{tr('Exporter en CSV')}</Button></p>
            <div className="scroll"><table>
              <thead><tr><th>{tr('Courriel')}</th><th>{tr('Abonné depuis')}</th><th><span className="sr">{tr('Actions')}</span></th></tr></thead>
              <tbody>{list.data!.map((s) => (
                <tr key={s.email}>
                  <td>{s.email}</td><td>{fmtDate(s.confirmedAt)}</td>
                  <td className="row-actions"><Button variant="ghost" icon={<Trash2 size={15} />} aria-label={tr('Retirer {name}', { name: s.email })} onClick={() => void ask(s.email)} /></td>
                </tr>
              ))}</tbody>
            </table></div>
          </>
        )}
      </Loader>
    </>
  );
}

function Compose() {
  const activities = useApi<Activity[]>('activities');
  const posts = useApi<Post[]>('posts');
  const mail = useApi<{ configured: boolean; links: boolean }>('mail');
  const [subject, setSubject] = useState('');
  const [text, setText] = useState('');
  const [to, setTo] = useState('members');
  const [count, setCount] = useState<number | null>(null);
  const [countError, setCountError] = useState('');
  const audience = audienceOf(to);
  const message = () => ({ subject, text, audience });
  const ready = Boolean(mail.data?.configured && mail.data.links);

  useEffect(() => {
    let current = true;
    setCount(null);
    setCountError('');
    api.post<{ count: number }>('/api/mailings/recipients', audienceOf(to))
      .then((r) => current && setCount(r.count))
      .catch((e: Error) => current && setCountError(e.message));
    return () => { current = false; };
  }, [to]);

  const test = useMutation({ mutationFn: () => api.post<{ to: string }>('/api/mailings/test', message()) });
  const send = useAction(() => api.post<Mailing>('/api/mailings', message()), 'mailings');
  const fill = async (id: string) => {
    if (!id) return;
    if ((subject || text) && !(await confirmAction({ title: tr('Remplacer le message?'), text: tr('L’objet et le texte saisis seront remplacés.'), action: tr('Remplacer') }))) return;
    await api.get<{ subject: string; text: string }>(`/api/mailings/article/${id}`).then((r) => { setSubject(r.subject); setText(r.text); }).catch(showError);
  };
  const submit = async () => {
    if (!(await confirmAction({ title: tr('Envoyer ce message?'), text: tr('{n} destinataires recevront ce message. Un message envoyé ne peut pas être rappelé.', { n: count ?? 0 }), action: tr('Envoyer') }))) return;
    send.mutate(undefined, { onSuccess: () => { setSubject(''); setText(''); toast(tr('Envoi commencé')); }, onError: showError });
  };
  const published = (posts.data ?? []).filter((p) => p.status === 'published');
  return (
    <section className="card">
      <h2>{tr('Nouveau message')}</h2>
      {mail.data && !ready && <p className="hint">{tr('Envoi impossible : il faut un serveur SMTP et l’adresse publique du site (« Réglages »).')}</p>}
      <SelectField label={tr('Destinataires')} value={to} options={[{ value: 'members', label: tr('Tous les membres actifs') }, { value: 'subscribers', label: tr('Abonnés à l’infolettre') }, ...(activities.data ?? []).map((a) => ({ value: a._id, label: tr('Inscrits : {name}', { name: `${a.title} (${a.date})` }) }))]} onChange={setTo} />
      {countError
        ? <p className="error" role="alert">{countError}</p>
        : <p className="hint">{count === null ? tr('Chargement…') : tr('{n} destinataires', { n: count })}</p>}
      {published.length > 0 && <SelectField label={tr('Reprendre un article')} value="" options={[{ value: '', label: tr('Choisir…') }, ...published.map((p) => ({ value: p._id, label: p.title }))]} onChange={(id) => void fill(id)} />}
      <TextField label={tr('Objet')} value={subject} maxLength={200} onChange={setSubject} />
      <TextArea label={tr('Message')} rows={10} value={text} help={tr('Texte simple. La signature et le lien de désabonnement sont ajoutés.')} onChange={setText} />
      <div className="row">
        <Button disabled={!ready || !subject.trim() || !text.trim()} busy={test.isPending} onClick={() => test.mutate(undefined, { onSuccess: (r) => toast(tr('Courriel d’essai envoyé à {to}', { to: r.to })), onError: showError })}>{tr('M’envoyer un essai')}</Button>
        <Button variant="primary" icon={<Send size={15} />} disabled={!ready || !subject.trim() || !text.trim() || !count} busy={send.isPending} onClick={() => void submit()}>{tr('Envoyer')}</Button>
      </div>
    </section>
  );
}

export function Mailings() {
  const list = useApi<Mailing[]>('mailings');
  const stop = useAction((id: string) => api.post(`/api/mailings/${id}/stop`), 'mailings');
  const resume = useAction((id: string) => api.post(`/api/mailings/${id}/resume`), 'mailings');
  const remove = useAction((id: string) => api.del(`/api/mailings/${id}`), 'mailings');
  const sending = list.data?.some((m) => m.status === 'sending');
  // La progression se suit sans recharger la page.
  useEffect(() => {
    if (!sending) return;
    const timer = setInterval(() => void queryClient.invalidateQueries({ queryKey: ['mailings'] }), 3000);
    return () => clearInterval(timer);
  }, [sending]);
  return (
    <>
      <PageHead title={tr('Courriels')} intro={tr('Les messages partent un à un, environ 20 par minute.')} />
      <ProNotice feature="mailings" />
      <Compose />
      <h2>{tr('Envois')}</h2>
      <Loader query={list}>
        {() => !list.data!.length ? <Empty>{tr('Aucun envoi.')}</Empty> : (
          <div className="scroll"><table>
            <thead><tr><th>{tr('Date')}</th><th>{tr('Objet')}</th><th>{tr('Destinataires')}</th><th>{tr('Envoyés')}</th><th>{tr('Échecs')}</th><th>{tr('Statut')}</th><th><span className="sr">{tr('Actions')}</span></th></tr></thead>
            <tbody>{list.data!.map((m) => (
              <tr key={m._id}>
                <td>{fmtDate(m.createdAt)}</td><td>{m.subject}</td>
                <td>{audienceLabel(m)} ({m.total})</td>
                <td>{m.sent}</td><td>{m.failed}</td><td>{STATUS[m.status]}</td>
                <td className="row-actions">
                  {m.status === 'sending' && <Button onClick={() => stop.mutate(m._id, { onError: showError })}>{tr('Arrêter')}</Button>}
                  {m.status === 'stopped' && <Button onClick={() => resume.mutate(m._id, { onError: showError })}>{tr('Reprendre')}</Button>}
                  {m.status !== 'sending' && <Button variant="ghost" icon={<Trash2 size={15} />} aria-label={tr('Supprimer {name}', { name: m.subject })} onClick={async () => { if (await confirmAction({ title: tr('Supprimer « {name} »?', { name: m.subject }), text: tr('L’envoi et sa liste d’adresses seront effacés. Les courriels déjà partis ne changent pas.'), action: tr('Supprimer'), danger: true })) remove.mutate(m._id, { onError: showError }); }} />}
                </td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </Loader>
      <Subscribers />
    </>
  );
}
