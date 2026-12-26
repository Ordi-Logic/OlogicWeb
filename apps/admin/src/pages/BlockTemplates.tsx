import { Copy, Download, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import type { BlockTemplate } from '@ologic/shared';
import { api, useAction, useApi, useCan } from '../api';
import { Button, confirmAction, download, Empty, Loader, Modal, PageHead, showError, TextField, toast } from '../ui';

function NewTemplate({ onClose }: { onClose: () => void }) {
  const [name, setName] = useState('');
  const navigate = useNavigate();
  const create = useAction(() => api.post<BlockTemplate>('/api/blockTemplates', { name }), 'blockTemplates', 'editor');
  const go = () => name.trim() && create.mutate(undefined, { onSuccess: (t) => navigate(`/blocs-modeles/${t._id}`), onError: showError });
  return (
    <Modal title="Nouveau bloc modèle" onClose={onClose} footer={<><Button onClick={onClose}>Annuler</Button><Button variant="primary" busy={create.isPending} disabled={!name.trim()} onClick={go}>Créer</Button></>}>
      <TextField label="Nom" autoFocus value={name} onChange={setName} onKeyDown={(e) => { if (e.key === 'Enter') go(); }} />
    </Modal>
  );
}

export function BlockTemplates() {
  const list = useApi<BlockTemplate[]>('blockTemplates');
  const canEdit = useCan('ecriture');
  const [creating, setCreating] = useState(false);
  const remove = useAction((id: string) => api.del(`/api/blockTemplates/${id}`), 'blockTemplates', 'editor');
  const copy = useAction((t: BlockTemplate) => api.post('/api/blockTemplates', { ...t, name: `${t.name} (copie)` }), 'blockTemplates', 'editor');
  return (
    <>
      <PageHead title="Blocs modèles" intro="Des formats réutilisables, avec des champs à remplir à chaque insertion dans une page ou un article.">
        {canEdit && <Button variant="primary" icon={<Plus size={16} />} onClick={() => setCreating(true)}>Nouveau bloc modèle</Button>}
      </PageHead>
      <Loader query={list}>
        {() => !list.data!.length ? <Empty>Aucun bloc modèle. Créez-en un pour un contenu qui revient souvent, comme une activité.</Empty> : (
          <table>
            <thead><tr><th>Nom</th><th>Champs</th><th>Blocs insérés</th><th><span className="sr">Actions</span></th></tr></thead>
            <tbody>
              {list.data!.map((t) => (
                <tr key={t._id}>
                  <td><Link to={`/blocs-modeles/${t._id}`}>{t.name}</Link><small> {t.description}</small></td>
                  <td>{t.fields.map((f) => f.label).join(', ')}</td>
                  <td>{t.sync ? <span className="tag tag-ok">Suivent le modèle</span> : <span className="tag">Figés</span>}</td>
                  <td className="row-actions">
                    {canEdit && (
                      <>
                        <Button variant="ghost" icon={<Copy size={16} />} title="Dupliquer" aria-label={`Dupliquer ${t.name}`} onClick={() => copy.mutate(t, { onSuccess: () => toast('Bloc modèle dupliqué'), onError: showError })} />
                        <Button variant="ghost" icon={<Download size={16} />} title="Exporter" aria-label={`Exporter ${t.name}`} onClick={() => download(`/api/export?scope=blockTemplates&id=${t._id}&media=1`)} />
                        <Button variant="ghost" icon={<Trash2 size={16} />} title="Supprimer" aria-label={`Supprimer ${t.name}`} onClick={async () => { if (await confirmAction({ title: `Supprimer « ${t.name} »?`, text: 'Les blocs figés déjà insérés restent en place.', action: 'Supprimer', danger: true })) remove.mutate(t._id, { onError: showError }); }} />
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Loader>
      {creating && <NewTemplate onClose={() => setCreating(false)} />}
    </>
  );
}
