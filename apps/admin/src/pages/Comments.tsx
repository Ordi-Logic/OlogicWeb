import { Check, Trash2 } from 'lucide-react';
import type { ModeratedComment, Settings } from '@ologic/shared';
import { api, useAction, useApi } from '../api';
import { Button, confirmAction, Empty, fmtDate, Loader, PageHead, showError } from '../ui';
import { tr } from '../i18n';

export function Comments() {
  const list = useApi<ModeratedComment[]>('comments');
  const settings = useApi<Settings>('settings');
  const approve = useAction((id: string) => api.post(`/api/comments/${id}/approve`), 'comments');
  const remove = useAction((id: string) => api.del(`/api/comments/${id}`), 'comments');
  const ask = async (c: ModeratedComment) => {
    if (await confirmAction({ title: tr('Supprimer ce commentaire?'), text: tr('Il sera effacé définitivement.'), action: tr('Supprimer'), danger: true })) remove.mutate(c._id, { onError: showError });
  };
  return (
    <>
      <PageHead title={tr('Commentaires')} intro={tr('Un commentaire ne paraît sur le site qu’après approbation.')} />
      {settings.data && (settings.data.comments ?? 'off') === 'off' && <p className="hint">{tr('Les commentaires sont désactivés : activez-les dans « Réglages ».')}</p>}
      <Loader query={list}>
        {() => !list.data!.length ? <Empty>{tr('Aucun commentaire.')}</Empty> : list.data!.map((c) => (
          <section key={c._id} className="card">
            <h2>{c.name} · {c.post.title}</h2>
            <p className="hint">{c.status === 'pending' ? tr('En attente') : tr('Approuvé')} · {fmtDate(c.createdAt)} · {c.email}</p>
            <p className="pre">{c.text}</p>
            <div className="row">
              {c.status === 'pending' && <Button variant="primary" icon={<Check size={15} />} onClick={() => approve.mutate(c._id, { onError: showError })}>{tr('Approuver')}</Button>}
              <a className="btn" href={`${c.post.lang ? `/${c.post.lang}` : ''}/articles/${c.post.slug}`} target="_blank" rel="noreferrer">{tr('Voir')}</a>
              <Button icon={<Trash2 size={15} />} onClick={() => void ask(c)}>{tr('Supprimer')}</Button>
            </div>
          </section>
        ))}
      </Loader>
    </>
  );
}
