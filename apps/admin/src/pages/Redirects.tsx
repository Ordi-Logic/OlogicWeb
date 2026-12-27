import { CornerDownRight, Plus, Trash2 } from 'lucide-react';
import { useRef, useState } from 'react';
import type { MissingItem, RedirectItem } from '@ologic/shared';
import { api, useAction, useApi, useCan } from '../api';
import { Button, confirmAction, Empty, fmtDate, Loader, PageHead, showError, TextField, toast } from '../ui';
import { tr } from '../i18n';

export function Redirects() {
  const list = useApi<{ redirects: RedirectItem[]; missing: MissingItem[] }>('redirects');
  const admin = useCan('admin');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const form = useRef<HTMLFormElement>(null);
  const add = useAction((b: { from: string; to: string }) => api.post('/api/redirects', b), 'redirects');
  const remove = useAction((path: string) => api.del(`/api/redirects?from=${encodeURIComponent(path)}`), 'redirects');
  const forget = useAction((path: string | null) => api.del(path === null ? '/api/missing' : `/api/missing?path=${encodeURIComponent(path)}`), 'redirects');

  const redirect = (path: string) => {
    setFrom(path);
    const input = form.current?.querySelectorAll('input')[1];
    form.current?.scrollIntoView({ block: 'nearest' });
    input?.focus();
  };

  return (
    <>
      <PageHead title={tr('Redirections')} intro={tr('Une page, un article ou une catégorie publié qui change d\'adresse est redirigé automatiquement.')} />
      {admin && (
        <form ref={form} className="card narrow" onSubmit={(e) => { e.preventDefault(); add.mutate({ from, to }, { onSuccess: () => { setFrom(''); setTo(''); toast(tr('Redirection ajoutée')); }, onError: showError }); }}>
          <h2>{tr('Ajouter une redirection')}</h2>
          <TextField label={tr('Ancienne adresse')} help={tr('Exemple : /ancien/contact.php. Sans effet tant qu\'une page en ligne porte cette adresse.')} value={from} onChange={setFrom} required />
          <TextField label={tr('Destination')} help={tr('Une adresse du site (/contact) ou une adresse complète (https://…).')} value={to} onChange={setTo} required />
          <Button type="submit" variant="primary" icon={<Plus size={15} />} busy={add.isPending}>{tr('Ajouter')}</Button>
        </form>
      )}
      <Loader query={list}>
        {() => (
          <>
            <h2>{tr('Adresses redirigées')}</h2>
            {!list.data!.redirects.length ? <Empty>{tr('Aucune redirection.')}</Empty> : (
              <table>
                <thead><tr><th>{tr('Ancienne adresse')}</th><th>{tr('Destination')}</th><th>{tr('Origine')}</th><th><span className="sr">{tr('Actions')}</span></th></tr></thead>
                <tbody>
                  {list.data!.redirects.map((r) => (
                    <tr key={r.from}>
                      <td><code>{r.from}</code></td>
                      <td>{r.to === null ? <small>{tr('Cible non publiée')}</small> : <code>{r.to}</code>}</td>
                      <td>{r.auto ? tr('Automatique') : tr('Manuelle')}<small> {fmtDate(r.createdAt)}</small></td>
                      <td className="row-actions">{admin && <Button variant="ghost" icon={<Trash2 size={16} />} aria-label={tr('Supprimer {name}', { name: r.from })} onClick={async () => { if (await confirmAction({ title: tr('Supprimer « {name} »?', { name: r.from }), text: tr('Cette adresse répondra « Page introuvable ».'), action: tr('Supprimer'), danger: true })) remove.mutate(r.from, { onError: showError }); }} />}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <div className="row spread section-head">
              <h2>{tr('Adresses introuvables')}</h2>
              {admin && Boolean(list.data!.missing.length) && <Button icon={<Trash2 size={15} />} onClick={() => forget.mutate(null, { onError: showError })}>{tr('Vider la liste')}</Button>}
            </div>
            {!list.data!.missing.length ? <Empty>{tr('Aucune adresse introuvable.')}</Empty> : (
              <table>
                <thead><tr><th>{tr('Adresse')}</th><th>{tr('Demandes')}</th><th>{tr('Dernière')}</th><th>{tr('Provenance')}</th><th><span className="sr">{tr('Actions')}</span></th></tr></thead>
                <tbody>
                  {list.data!.missing.map((m) => (
                    <tr key={m.path}>
                      <td><code>{m.path}</code></td>
                      <td>{m.count}</td>
                      <td>{fmtDate(m.lastAt)}</td>
                      <td>{m.referrer}</td>
                      <td className="row-actions">
                        {admin && (
                          <>
                            <Button icon={<CornerDownRight size={15} />} aria-label={tr('Rediriger {name}', { name: m.path })} onClick={() => redirect(m.path)}>{tr('Rediriger')}</Button>
                            <Button variant="ghost" icon={<Trash2 size={16} />} aria-label={tr('Retirer {label}', { label: m.path })} onClick={() => forget.mutate(m.path, { onError: showError })} />
                          </>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </>
        )}
      </Loader>
    </>
  );
}
