import { ArrowDown, ArrowUp, CornerDownRight, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { newId, type Menu, type MenuItem } from '@ologic/shared';
import { api, useAction, useApi, useCan, type PageSummary } from '../api';
import { LinkInput } from '../components/LinkInput';
import { Button, confirmAction, Empty, Loader, moveItem, PageHead, SelectField, showError, TextField, toast } from '../ui';

type Leaf = MenuItem['children'][number];

function ItemRow<T extends Leaf>({ item, pages, onChange, onMove, onRemove, onAddChild }: { item: T; pages: PageSummary[]; onChange: (i: T) => void; onMove: (by: number) => void; onRemove: () => void; onAddChild?: () => void }) {
  const page = pages.find((p) => p._id === item.pageId);
  return (
    <div className="menu-row">
      <TextField label="Libellé" value={item.label} onChange={(label) => onChange({ ...item, label })} />
      <SelectField label="Destination" value={item.pageId} options={[{ value: '', label: 'Adresse libre' }, ...pages.map((p) => ({ value: p._id, label: p.title }))]} help={page && !page.published ? 'Cette page n’est pas publiée : le lien reste caché.' : undefined} onChange={(pageId) => onChange({ ...item, pageId, href: pageId ? '' : item.href, label: item.label || pages.find((p) => p._id === pageId)?.title || '' })} />
      {item.pageId ? <span /> : <LinkInput label="Adresse" value={item.href} onChange={(href) => onChange({ ...item, href })} />}
      <div className="row">
        <Button variant="ghost" icon={<ArrowUp size={15} />} aria-label={`Monter ${item.label}`} onClick={() => onMove(-1)} />
        <Button variant="ghost" icon={<ArrowDown size={15} />} aria-label={`Descendre ${item.label}`} onClick={() => onMove(1)} />
        {onAddChild && <Button variant="ghost" icon={<CornerDownRight size={15} />} aria-label={`Ajouter un sous-élément à ${item.label}`} title="Ajouter un sous-élément" onClick={onAddChild} />}
        <Button variant="ghost" icon={<Trash2 size={15} />} aria-label={`Retirer ${item.label}`} onClick={onRemove} />
      </div>
    </div>
  );
}

function MenuForm({ menu, canEdit }: { menu: Menu; canEdit: boolean }) {
  const [d, setD] = useState(menu);
  const pages = useApi<PageSummary[]>('pages').data?.filter((p) => p.kind === 'page') ?? [];
  const save = useAction((m: Menu) => api.put<Menu>(`/api/menus/${m._id}`, m), 'menus', 'editor');
  const remove = useAction((id: string) => api.del(`/api/menus/${id}`), 'menus', 'editor');
  const items = (list: MenuItem[]) => setD({ ...d, items: list });
  const leaf = (): Leaf => ({ id: newId(), label: '', pageId: '', href: '' });
  return (
    <section className="card">
      <fieldset className="plain" disabled={!canEdit}>
        <TextField label="Nom du menu" value={d.name} onChange={(name) => setD({ ...d, name })} />
        {d.items.map((item, i) => (
          <div key={item.id} className="menu-item">
            <ItemRow item={item} pages={pages} onChange={(x) => items(d.items.map((y) => (y.id === x.id ? x : y)))} onMove={(by) => items(moveItem(d.items, i, by))} onRemove={() => items(d.items.filter((y) => y.id !== item.id))} onAddChild={() => items(d.items.map((y) => (y.id === item.id ? { ...y, children: [...y.children, leaf()] } : y)))} />
            <div className="menu-children">
              {item.children.map((c, n) => {
                const children = (list: Leaf[]) => items(d.items.map((y) => (y.id === item.id ? { ...y, children: list } : y)));
                return <ItemRow key={c.id} item={c} pages={pages} onChange={(x) => children(item.children.map((y) => (y.id === x.id ? x : y)))} onMove={(by) => children(moveItem(item.children, n, by))} onRemove={() => children(item.children.filter((y) => y.id !== c.id))} />;
              })}
            </div>
          </div>
        ))}
        {canEdit && (
          <div className="row spread">
            <Button icon={<Plus size={15} />} onClick={() => items([...d.items, { ...leaf(), children: [] }])}>Ajouter un élément</Button>
            <div className="row">
              <Button variant="ghost" icon={<Trash2 size={15} />} onClick={async () => { if (await confirmAction({ title: `Supprimer « ${menu.name} »?`, text: 'Les blocs qui affichent ce menu deviendront vides.', action: 'Supprimer', danger: true })) remove.mutate(menu._id, { onError: showError }); }}>Supprimer le menu</Button>
              <Button variant="primary" busy={save.isPending} disabled={JSON.stringify(d) === JSON.stringify(menu)} onClick={() => save.mutate(d, { onSuccess: () => toast('Menu enregistré'), onError: showError })}>Enregistrer</Button>
            </div>
          </div>
        )}
      </fieldset>
    </section>
  );
}

export function Menus() {
  const menus = useApi<Menu[]>('menus');
  const canEdit = useCan('ecriture');
  const create = useAction(() => api.post('/api/menus', { name: 'Nouveau menu' }), 'menus', 'editor');
  return (
    <>
      <PageHead title="Menus" intro="Les changements enregistrés apparaissent tout de suite sur le site.">{canEdit && <Button variant="primary" icon={<Plus size={16} />} busy={create.isPending} onClick={() => create.mutate(undefined, { onError: showError })}>Nouveau menu</Button>}</PageHead>
      <Loader query={menus}>{() => menus.data!.length ? menus.data!.map((m) => <MenuForm key={m._id + m.updatedAt} menu={m} canEdit={canEdit} />) : <Empty>Aucun menu.</Empty>}</Loader>
    </>
  );
}
