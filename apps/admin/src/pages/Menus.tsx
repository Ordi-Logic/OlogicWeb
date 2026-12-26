import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, ChevronsDownUp, ChevronsUpDown, CornerDownRight, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { categoryTree, MENU_DISPLAY, MENU_VISIBILITY, newId, type Category, type Menu, type MenuGroup, type MenuItem, type MenuLeaf } from '@ologic/shared';
import { api, useAction, useApi, useCan, type PageSummary } from '../api';
import { LinkInput } from '../components/LinkInput';
import { ImageInput } from '../components/MediaPicker';
import { Button, confirmAction, Empty, fmtDate, Loader, moveItem, NumberField, PageHead, SelectField, showError, TextField, toast, Toggle } from '../ui';

/** Élément à n'importe quel niveau; seuls les deux premiers ont des sous-éléments. */
type Node = MenuLeaf & { children?: Node[]; display?: MenuItem['display'] };
interface Choices { pages: PageSummary[]; categories: Category[] }

const leaf = (): MenuLeaf => ({ id: newId(), label: '', pageId: '', categoryId: '', href: '', visibility: 'all', description: '', image: '', subcategories: false, articles: 0 });
const LEVELS = 3;
/** Identifiants des éléments, à tous les niveaux. */
const allIds = (list: Node[]): string[] => list.flatMap((n) => [n.id, ...allIds(n.children ?? [])]);
interface Folding { closed: ReadonlySet<string>; toggle: (id: string) => void }

function ItemRow({ node, level, tile, choices, folding, onChange, onMove, onRemove }: { node: Node; level: number; /** Sous-élément d'un sous-menu en cartes. */ tile?: boolean; choices: Choices; folding: Folding; onChange: (n: Node) => void; onMove: (by: number) => void; onRemove: () => void }) {
  const { pages, categories } = choices;
  const page = pages.find((p) => p._id === node.pageId);
  const target = node.pageId ? `page:${node.pageId}` : node.categoryId ? `cat:${node.categoryId}` : '';
  const options = [
    { value: '', label: 'Adresse libre' },
    ...pages.map((p) => ({ value: `page:${p._id}`, label: `Page : ${p.title}` })),
    ...categoryTree(categories).map(({ category: c, depth }) => ({ value: `cat:${c._id}`, label: `Catégorie : ${depth ? '— ' : ''}${c.name}` })),
  ];
  const choose = (value: string) => {
    const [kind, id] = value.split(':');
    const name = kind === 'page' ? pages.find((p) => p._id === id)?.title : categories.find((c) => c._id === id)?.name;
    onChange({ ...node, pageId: kind === 'page' ? id : '', categoryId: kind === 'cat' ? id : '', href: value ? '' : node.href, label: node.label || name || '', articles: kind === 'cat' ? node.articles : 0, subcategories: kind === 'cat' && node.subcategories });
  };
  const children = node.children ?? [];
  const setChildren = (list: Node[]) => onChange({ ...node, children: list });
  const name = node.label || 'élément';
  const open = !folding.closed.has(node.id);
  const fold = <Button variant="ghost" icon={open ? <ChevronDown size={15} /> : <ChevronRight size={15} />} aria-expanded={open} aria-label={`${open ? 'Réduire' : 'Déplier'} ${name}`} title={open ? 'Réduire' : 'Déplier'} onClick={() => folding.toggle(node.id)} />;
  const actions = (
    <div className="row">
      <Button variant="ghost" icon={<ArrowUp size={15} />} aria-label={`Monter ${name}`} onClick={() => onMove(-1)} />
      <Button variant="ghost" icon={<ArrowDown size={15} />} aria-label={`Descendre ${name}`} onClick={() => onMove(1)} />
      {level < LEVELS && <Button variant="ghost" icon={<CornerDownRight size={15} />} aria-label={`Ajouter un sous-élément à ${name}`} title="Ajouter un sous-élément" onClick={() => setChildren([...children, level + 1 < LEVELS ? { ...leaf(), children: [] } : leaf()])} />}
      <Button variant="ghost" icon={<Trash2 size={15} />} aria-label={`Retirer ${name}`} onClick={onRemove} />
    </div>
  );
  const destination = target ? (options.find((o) => o.value === target)?.label ?? 'Destination introuvable') : node.href;
  return (
    <div className="menu-item">
      {open ? (
        <>
          <div className="menu-row">
            <div className="row">{fold}</div>
            <TextField label="Libellé" value={node.label} onChange={(label) => onChange({ ...node, label })} />
            <SelectField label="Destination" value={target} options={options} help={page && !page.published ? 'Cette page n’est pas publiée : le lien reste caché.' : undefined} onChange={choose} />
            {node.pageId || node.categoryId ? <span /> : <LinkInput label="Adresse" value={node.href} onChange={(href) => onChange({ ...node, href })} />}
            {actions}
          </div>
          <div className="menu-options">
            <SelectField label="Visible par" value={node.visibility} options={Object.entries(MENU_VISIBILITY).map(([value, label]) => ({ value, label }))} onChange={(v) => onChange({ ...node, visibility: v as MenuLeaf['visibility'] })} />
            {node.categoryId && level < LEVELS && <Toggle label="Sous-catégories en sous-menu" checked={Boolean(node.subcategories)} onChange={(subcategories) => onChange({ ...node, subcategories })} />}
            {node.categoryId && <NumberField label="Articles en sous-menu" help="0 : simple lien vers la catégorie." min={0} max={20} value={node.articles} onChange={(articles) => onChange({ ...node, articles })} />}
            {level === 1 && (children.length > 0 || (node.categoryId && (node.articles > 0 || node.subcategories))) && (
              <SelectField label="Présentation du sous-menu" help="Dans un menu horizontal." value={node.display ?? 'dropdown'} options={Object.entries(MENU_DISPLAY).map(([value, label]) => ({ value, label }))} onChange={(v) => onChange({ ...node, display: v as MenuItem['display'] })} />
            )}
            <TextField label="Description" value={node.description ?? ''} help={level === 1 ? 'Titre affiché en haut du panneau.' : node.categoryId ? 'Affichée dans un panneau; vide : celle de la catégorie.' : 'Affichée sous le lien dans un panneau.'} onChange={(description) => onChange({ ...node, description })} />
            {tile && <ImageInput label="Image de la carte" value={node.image ?? ''} onChange={(image) => onChange({ ...node, image })} />}
          </div>
        </>
      ) : (
        <div className="menu-summary">
          {fold}
          <strong>{node.label || 'Sans libellé'}</strong>
          <span>{[destination, node.visibility !== 'all' && MENU_VISIBILITY[node.visibility], node.display && node.display !== 'dropdown' && MENU_DISPLAY[node.display]].filter(Boolean).join(' · ')}</span>
          {actions}
        </div>
      )}
      {children.length > 0 && (
        <div className="menu-children">
          {children.map((c, n) => <ItemRow key={c.id} node={c} level={level + 1} tile={node.display === 'cards'} choices={choices} folding={folding} onChange={(x) => setChildren(children.map((y) => (y.id === x.id ? x : y)))} onMove={(by) => setChildren(moveItem(children, n, by))} onRemove={() => setChildren(children.filter((y) => y.id !== c.id))} />)}
        </div>
      )}
    </div>
  );
}

const useRemoveMenu = () => {
  const remove = useAction((id: string) => api.del(`/api/menus/${id}`), 'menus', 'editor');
  return async (menu: Menu, done?: () => void) => {
    if (await confirmAction({ title: `Supprimer « ${menu.name} »?`, text: 'Les blocs qui affichent ce menu deviendront vides.', action: 'Supprimer', danger: true })) remove.mutate(menu._id, { onSuccess: done, onError: showError });
  };
};

function MenuForm({ menu, choices, canEdit }: { menu: Menu; choices: Choices; canEdit: boolean }) {
  const [d, setD] = useState(menu);
  const navigate = useNavigate();
  const save = useAction((m: Menu) => api.put<Menu>(`/api/menus/${m._id}`, m), 'menus', 'editor');
  const remove = useRemoveMenu();
  const items = (list: Node[]) => setD({ ...d, items: list as MenuItem[] });
  const changed = JSON.stringify(d) !== JSON.stringify(menu);
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
  const folding: Folding = {
    closed,
    toggle: (id) => setClosed((set) => {
      const next = new Set(set);
      if (!next.delete(id)) next.add(id);
      return next;
    }),
  };
  return (
    <>
      <PageHead title={d.name || 'Menu'} intro="Les changements enregistrés apparaissent tout de suite sur le site.">
        <Link className="btn" to="/menus">Tous les menus</Link>
        {canEdit && <Button variant="ghost" icon={<Trash2 size={15} />} onClick={() => void remove(menu, () => navigate('/menus'))}>Supprimer le menu</Button>}
        {canEdit && <Button variant="primary" busy={save.isPending} disabled={!changed} onClick={() => save.mutate(d, { onSuccess: (m) => { setD(m); toast('Menu enregistré'); }, onError: showError })}>Enregistrer</Button>}
      </PageHead>
      <section className="card">
        <fieldset className="plain" disabled={!canEdit}>
          <TextField label="Nom du menu" value={d.name} onChange={(name) => setD({ ...d, name })} />
        </fieldset>
        {/* Hors du fieldset : replier reste possible en lecture seule. */}
        {d.items.length > 0 && (
          <div className="row menu-folding">
            <Button variant="ghost" icon={<ChevronsDownUp size={15} />} onClick={() => setClosed(new Set(allIds(d.items as Node[])))}>Tout réduire</Button>
            <Button variant="ghost" icon={<ChevronsUpDown size={15} />} onClick={() => setClosed(new Set())}>Tout déplier</Button>
          </div>
        )}
        <fieldset className="plain" disabled={!canEdit}>
          {d.items.map((item, i) => <ItemRow key={item.id} node={item} level={1} choices={choices} folding={folding} onChange={(x) => items(d.items.map((y) => (y.id === x.id ? x : y) as Node))} onMove={(by) => items(moveItem(d.items, i, by))} onRemove={() => items(d.items.filter((y) => y.id !== item.id))} />)}
          {canEdit && <Button icon={<Plus size={15} />} onClick={() => items([...d.items, { ...leaf(), display: 'dropdown', children: [] as MenuGroup[] }])}>Ajouter un élément</Button>}
        </fieldset>
      </section>
    </>
  );
}

export function MenuEditor() {
  const id = useParams().id!;
  const menu = useApi<Menu>(`menus/${id}`);
  const pages = useApi<PageSummary[]>('pages');
  const categories = useApi<Category[]>('categories');
  const canEdit = useCan('ecriture');
  if (!menu.data || !pages.data || !categories.data) return <Loader query={menu.data ? (pages.data ? categories : pages) : menu}>{() => null}</Loader>;
  return <MenuForm key={id} menu={menu.data} choices={{ pages: pages.data.filter((p) => p.kind === 'page'), categories: categories.data }} canEdit={canEdit} />;
}

export function Menus() {
  const menus = useApi<Menu[]>('menus');
  const canEdit = useCan('ecriture');
  const navigate = useNavigate();
  const create = useAction(() => api.post<Menu>('/api/menus', { name: 'Nouveau menu' }), 'menus', 'editor');
  const remove = useRemoveMenu();
  return (
    <>
      <PageHead title="Menus">{canEdit && <Button variant="primary" icon={<Plus size={16} />} busy={create.isPending} onClick={() => create.mutate(undefined, { onSuccess: (m) => navigate(`/menus/${m._id}`), onError: showError })}>Nouveau menu</Button>}</PageHead>
      <Loader query={menus}>
        {() => !menus.data!.length ? <Empty>Aucun menu. Créez-en un, puis affichez-le avec un bloc Menu.</Empty> : (
          <table>
            <thead><tr><th>Nom</th><th>Éléments</th><th>Modification</th><th><span className="sr">Actions</span></th></tr></thead>
            <tbody>
              {menus.data!.map((m) => (
                <tr key={m._id}>
                  <td><Link to={`/menus/${m._id}`}>{m.name}</Link></td>
                  <td>{m.items.map((i) => i.label).join(', ')}</td>
                  <td>{fmtDate(m.updatedAt)}</td>
                  <td className="row-actions">{canEdit && <Button variant="ghost" icon={<Trash2 size={16} />} aria-label={`Supprimer ${m.name}`} title="Supprimer" onClick={() => void remove(m)} />}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Loader>
    </>
  );
}
