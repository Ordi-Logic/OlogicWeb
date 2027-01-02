import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { newId, type Menu } from '@ologic/shared';
import { api, useApi } from '../api';
import { Button, SelectField, showError, toast } from '../ui';
import { tr } from '../i18n';

type Entry = { pageId: string; children?: Entry[] };
const links = (list: Entry[], pageId: string): boolean => list.some((e) => e.pageId === pageId || links(e.children ?? [], pageId));

/** Après la première publication : une page absente des menus est difficile à trouver pour les visiteurs. */
export function AddToMenu({ pageId, title, onClose }: { pageId: string; title: string; onClose: () => void }) {
  const client = useQueryClient();
  const menus = useApi<Menu[]>('menus');
  const [chosen, setChosen] = useState('');
  const [busy, setBusy] = useState(false);
  const own = (menus.data ?? []).filter((m) => !m.translationOf);
  if (!own.length || own.some((m) => links(m.items, pageId))) return null;
  const menu = own.find((m) => m._id === chosen) ?? own[0]!;
  const add = async () => {
    setBusy(true);
    try {
      // La version la plus récente : le menu a pu changer depuis l'ouverture de l'éditeur.
      const fresh = await api.get<Menu>(`/api/menus/${menu._id}`);
      await api.put(`/api/menus/${menu._id}`, { ...fresh, items: [...fresh.items, { id: newId(), label: title.slice(0, 100), pageId, display: 'dropdown', children: [] }] });
      await Promise.all(['menus', 'editor'].map((key) => client.invalidateQueries({ queryKey: [key] })));
      toast(tr('Page ajoutée au menu « {name} »', { name: menu.name }));
      onClose();
    } catch (e) {
      showError(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="banner menu-offer" role="region" aria-label={tr('Ajouter au menu')}>
      <span>{tr('Cette page n’est dans aucun menu : les visiteurs auront du mal à la trouver.')}</span>
      {own.length > 1 && <SelectField label={tr('Menu')} value={menu._id} options={own.map((m) => ({ value: m._id, label: m.name }))} onChange={setChosen} />}
      <Button variant="primary" busy={busy} onClick={() => void add()}>{own.length > 1 ? tr('Ajouter au menu') : tr('Ajouter au menu « {name} »', { name: menu.name })}</Button>
      <Button onClick={onClose}>{tr('Non merci')}</Button>
    </div>
  );
}
