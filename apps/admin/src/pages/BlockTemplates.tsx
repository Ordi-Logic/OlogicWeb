import { Copy, Download, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import type { BlockTemplate } from '@ologic/shared';
import { api, useAction, useApi, useCan } from '../api';
import { Button, confirmAction, download, Empty, Loader, Modal, PageHead, showError, TextField, toast } from '../ui';
import { OtherVersion, useSecondLang } from '../components/Translations';
import { tr } from '../i18n';

function NewTemplate({ onClose }: { onClose: () => void }) {
  const [name, setName] = useState('');
  const navigate = useNavigate();
  const create = useAction(() => api.post<BlockTemplate>('/api/blockTemplates', { name }), 'blockTemplates', 'editor');
  const go = () => name.trim() && create.mutate(undefined, { onSuccess: (t) => navigate(`/blocs-modeles/${t._id}`), onError: showError });
  return (
    <Modal title={tr('Nouveau bloc modèle')} onClose={onClose} footer={<><Button onClick={onClose}>{tr('Annuler')}</Button><Button variant="primary" busy={create.isPending} disabled={!name.trim()} onClick={go}>{tr('Créer')}</Button></>}>
      <TextField label={tr('Nom')} autoFocus value={name} onChange={setName} onKeyDown={(e) => { if (e.key === 'Enter') go(); }} />
    </Modal>
  );
}

export function BlockTemplates() {
  const list = useApi<BlockTemplate[]>('blockTemplates');
  const canEdit = useCan('ecriture');
  const [creating, setCreating] = useState(false);
  const second = useSecondLang();
  const remove = useAction((id: string) => api.del(`/api/blockTemplates/${id}`), 'blockTemplates', 'editor');
  const copy = useAction((t: BlockTemplate) => api.post('/api/blockTemplates', { ...t, name: tr('{name} (copie)', { name: t.name }) }), 'blockTemplates', 'editor');
  return (
    <>
      <PageHead title={tr('Blocs modèles')} intro={tr('Des formats réutilisables, avec des champs à remplir à chaque insertion dans une page ou un article.')}>
        {canEdit && <Button variant="primary" icon={<Plus size={16} />} onClick={() => setCreating(true)}>{tr('Nouveau bloc modèle')}</Button>}
      </PageHead>
      <Loader query={list}>
        {() => !list.data!.length ? <Empty>{tr('Aucun bloc modèle. Créez-en un pour un contenu qui revient souvent, comme une activité.')}</Empty> : (
          <table>
            <thead><tr><th>{tr('Nom')}</th><th>{tr('Champs')}</th><th>{tr('Blocs insérés')}</th>{second && <th>{tr('Traduction')}</th>}<th><span className="sr">{tr('Actions')}</span></th></tr></thead>
            <tbody>
              {list.data!.filter((t) => !t.translationOf).map((t) => (
                <tr key={t._id}>
                  <td><Link to={`/blocs-modeles/${t._id}`}>{t.name}</Link><small> {t.description}</small></td>
                  <td>{t.fields.map((f) => f.label).join(', ')}</td>
                  <td>{t.sync ? <span className="tag tag-ok">{tr('Suivent le modèle')}</span> : <span className="tag">{tr('Figés')}</span>}</td>
                  {second && <td><OtherVersion collection="blockTemplates" doc={t} removable /></td>}
                  <td className="row-actions">
                    {canEdit && (
                      <>
                        <Button variant="ghost" icon={<Copy size={16} />} title={tr('Dupliquer')} aria-label={tr('Dupliquer {name}', { name: t.name })} onClick={() => copy.mutate(t, { onSuccess: () => toast(tr('Bloc modèle dupliqué')), onError: showError })} />
                        <Button variant="ghost" icon={<Download size={16} />} title={tr('Exporter')} aria-label={tr('Exporter {name}', { name: t.name })} onClick={() => download(`/api/export?scope=blockTemplates&id=${t._id}&media=1`)} />
                        <Button variant="ghost" icon={<Trash2 size={16} />} title={tr('Supprimer')} aria-label={tr('Supprimer {name}', { name: t.name })} onClick={async () => { if (await confirmAction({ title: tr('Supprimer « {name} »?', { name: t.name }), text: tr('Les blocs figés déjà insérés restent en place.'), action: tr('Supprimer'), danger: true })) remove.mutate(t._id, { onError: showError }); }} />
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
