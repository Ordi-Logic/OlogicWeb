import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import type { Promo } from '@ologic/shared';
import { api, useAction, useApi, useCan } from '../../api';
import { Button, confirmAction, Empty, Loader, Modal, NumberField, PageHead, SelectField, showError, TextField, Toggle } from '../../ui';
import { ProNotice, useLocked } from '../../components/ProNotice';
import { useFormDialog } from '../../components/Unsaved';
import { tr } from '../../i18n';
import { MoneyField, useMoney } from './common';

type Draft = Partial<Promo> & Pick<Promo, 'code' | 'type' | 'value' | 'startDate' | 'endDate' | 'maxUses' | 'minSubtotal' | 'active'>;
const EMPTY: Draft = { code: '', type: 'percent', value: 10, startDate: '', endDate: '', maxUses: 0, minSubtotal: 0, active: true };

function PromoDialog({ promo, onClose }: { promo: Draft; onClose: () => void }) {
  const [d, setD] = useState(promo);
  const save = useAction((p: Draft) => (p._id ? api.put<Promo>(`/api/promos/${p._id}`, p) : api.post<Promo>('/api/promos', p)), 'promos');
  const submit = () => {
    if (!save.isPending) save.mutate(d, { onSuccess: onClose, onError: showError });
  };
  const { close } = useFormDialog(d, onClose, submit);
  return (
    <Modal title={promo._id ? promo.code : tr('Nouveau code promo')} onClose={close}
      footer={<Button variant="primary" busy={save.isPending} onClick={submit}>{tr('Enregistrer')}</Button>}>
      <TextField label={tr('Code')} value={d.code} onChange={(code) => setD({ ...d, code: code.toUpperCase() })} />
      <SelectField label={tr('Type de rabais')} value={d.type} options={[{ value: 'percent', label: tr('Pourcentage') }, { value: 'amount', label: tr('Montant') }]} onChange={(type) => setD({ ...d, type: type as Promo['type'], value: type === 'percent' ? 10 : 500 })} />
      {d.type === 'percent'
        ? <NumberField label={tr('Pourcentage')} min={1} max={100} value={d.value} onChange={(value) => setD({ ...d, value })} />
        : <MoneyField label={tr('Montant')} value={d.value} onChange={(value) => setD({ ...d, value })} />}
      <div className="two">
        <TextField label={tr('Début')} type="date" value={d.startDate} onChange={(startDate) => setD({ ...d, startDate })} />
        <TextField label={tr('Fin')} type="date" value={d.endDate} onChange={(endDate) => setD({ ...d, endDate })} />
      </div>
      <NumberField label={tr('Utilisations au maximum')} min={0} max={1000000} value={d.maxUses} help={tr('0 : sans limite.')} onChange={(maxUses) => setD({ ...d, maxUses })} />
      <MoneyField label={tr('Achat minimum')} value={d.minSubtotal} onChange={(minSubtotal) => setD({ ...d, minSubtotal })} />
      <Toggle label={tr('Actif')} checked={d.active} onChange={(active) => setD({ ...d, active })} />
    </Modal>
  );
}

export function Promos() {
  const list = useApi<Promo[]>('promos');
  const canEdit = useCan('boutique');
  const locked = useLocked('shop');
  const money = useMoney();
  const [editing, setEditing] = useState<Draft | null>(null);
  const remove = useAction((id: string) => api.del(`/api/promos/${id}`), 'promos');
  return (
    <>
      <PageHead title={tr('Codes promo')}>
        {canEdit && <Button variant="primary" icon={<Plus size={16} />} disabled={locked} onClick={() => setEditing(EMPTY)}>{tr('Nouveau code promo')}</Button>}
      </PageHead>
      <ProNotice feature="shop" />
      <Loader query={list}>
        {() => list.data!.length ? (
          <ul className="list">
            {list.data!.map((p) => (
              <li key={p._id}>
                <span>
                  {canEdit ? <button type="button" className="btn btn-ghost" onClick={() => setEditing(p)}>{p.code}</button> : p.code}
                  <small> {p.type === 'percent' ? `${p.value} %` : money(p.value)} · {p.maxUses ? tr('{n} utilisations sur {max}', { n: p.uses, max: p.maxUses }) : tr('{n} utilisations', { n: p.uses })}{p.endDate && ` · ${tr('jusqu’au {date}', { date: p.endDate })}`}</small>
                  {!p.active && <span className="tag">{tr('Inactif')}</span>}
                </span>
                {canEdit && <Button variant="ghost" icon={<Trash2 size={16} />} aria-label={tr('Supprimer {name}', { name: p.code })} onClick={async () => { if (await confirmAction({ title: tr('Supprimer « {name} »?', { name: p.code }), text: tr('Le code ne pourra plus être utilisé.'), action: tr('Supprimer'), danger: true })) remove.mutate(p._id, { onError: showError }); }} />}
              </li>
            ))}
          </ul>
        ) : <Empty>{tr('Aucun code promo.')}</Empty>}
      </Loader>
      {editing && <PromoDialog promo={editing} onClose={() => setEditing(null)} />}
    </>
  );
}
