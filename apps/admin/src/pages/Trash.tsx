import { RotateCcw, Trash2 } from 'lucide-react';
import type { TrashItem } from '@ologic/shared';
import { api, useAction, useApi, useCan } from '../api';
import { Button, confirmAction, Empty, fmtDate, Loader, PageHead, showError, toast } from '../ui';

export function Trash() {
  const items = useApi<TrashItem[]>('trash');
  const canEdit = useCan('ecriture');
  const restore = useAction((id: string) => api.post(`/api/trash/${id}/restore`), 'trash', 'pages', 'posts');
  const erase = useAction((id: string) => api.del(`/api/trash/${id}`), 'trash');
  const empty = useAction(() => api.del('/api/trash'), 'trash');
  const text = 'Cette suppression est définitive.';
  return (
    <>
      <PageHead title="Corbeille" intro="Les pages et les articles supprimés sont gardés 30 jours. Un élément restauré revient en brouillon.">
        {canEdit && Boolean(items.data?.length) && <Button icon={<Trash2 size={16} />} onClick={async () => { if (await confirmAction({ title: 'Vider la corbeille?', text, action: 'Vider', danger: true })) empty.mutate(undefined, { onError: showError }); }}>Vider la corbeille</Button>}
      </PageHead>
      <Loader query={items}>
        {() => !items.data!.length ? <Empty>La corbeille est vide.</Empty> : (
          <table>
            <thead><tr><th>Titre</th><th>Type</th><th>Adresse</th><th>Supprimé</th><th><span className="sr">Actions</span></th></tr></thead>
            <tbody>
              {items.data!.map((i) => (
                <tr key={i._id}>
                  <td>{i.title}</td>
                  <td>{i.collection === 'pages' ? 'Page' : 'Article'}</td>
                  <td><code>{i.collection === 'pages' ? `/${i.slug}` : `/articles/${i.slug}`}</code></td>
                  <td>{fmtDate(i.deletedAt)}<small> {i.by}</small></td>
                  <td className="row-actions">
                    {canEdit && (
                      <>
                        <Button icon={<RotateCcw size={15} />} aria-label={`Restaurer ${i.title}`} onClick={() => restore.mutate(i._id, { onSuccess: () => toast('Restauré en brouillon'), onError: showError })}>Restaurer</Button>
                        <Button variant="ghost" icon={<Trash2 size={16} />} title="Supprimer définitivement" aria-label={`Supprimer définitivement ${i.title}`} onClick={async () => { if (await confirmAction({ title: `Supprimer « ${i.title} » définitivement?`, text, action: 'Supprimer', danger: true })) erase.mutate(i._id, { onError: showError }); }} />
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Loader>
    </>
  );
}
