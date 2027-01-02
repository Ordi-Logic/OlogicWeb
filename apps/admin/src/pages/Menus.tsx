import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, ChevronsDownUp, ChevronsUpDown, CornerDownRight, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { categoryTree, MENU_DISPLAY, MENU_VISIBILITY, newId, type Category, type Menu, type MenuGroup, type MenuItem, type MenuLeaf } from '@ologic/shared';
import { api, useAction, useApi, useCan, type PageSummary } from '../api';
import { LinkInput } from '../components/LinkInput';
import { ImageInput } from '../components/MediaPicker';
import { Button, confirmAction, Empty, fmtDate, Loader, moveItem, NumberField, PageHead, SelectField, showError, TextField, toast, Toggle } from '../ui';
import { DocLang, OtherVersion, useSecondLang } from '../components/Translations';
import { saveFailed, useDraft, useUnsaved } from '../components/Unsaved';
import { tr } from '../i18n';

/** Élément à n'importe quel niveau; seuls les deux premiers ont des sous-éléments. */
type Node = MenuLeaf & { children?: Node[]; display?: MenuItem['display'] };
interface Choices { pages: PageSummary[]; categories: Category[] }

const leaf = (): MenuLeaf => ({ id: newId(), label: '', pageId: '', categoryId: '', href: '', visibility: 'all', description: '', image: '', subcategories: false, articles: 0 });
const LEVELS = 3;
/** La boutique n'est pas une page : son lien est son adresse. */
const SHOP = '/boutique';
/** Identifiants des éléments, à tous les niveaux. */
const allIds = (list: Node[]): string[] => list.flatMap((n) => [n.id, ...allIds(n.children ?? [])]);
interface Folding { closed: ReadonlySet<string>; toggle: (id: string) => void }

function ItemRow({ node, level, tile, choices, folding, onChange, onMove, onRemove }: { node: Node; level: number; /** Sous-élément d'un sous-menu en cartes. */ tile?: boolean; choices: Choices; folding: Folding; onChange: (n: Node) => void; onMove: (by: number) => void; onRemove: () => void }) {
  const { pages, categories } = choices;
  const page = pages.find((p) => p._id === node.pageId);
  const target = node.pageId ? `page:${node.pageId}` : node.categoryId ? `cat:${node.categoryId}` : node.href === SHOP ? 'shop' : '';
  const options = [
    { value: '', label: tr('Adresse libre') },
    { value: 'shop', label: tr('Boutique') },
    ...pages.map((p) => ({ value: `page:${p._id}`, label: tr('Page : {title}', { title: p.title }) })),
    ...categoryTree(categories).map(({ category: c, depth }) => ({ value: `cat:${c._id}`, label: tr('Catégorie : {n}{name}', { n: depth ? '— ' : '', name: c.name }) })),
  ];
  const choose = (value: string) => {
    const [kind, id] = value.split(':');
    const name = kind === 'page' ? pages.find((p) => p._id === id)?.title : kind === 'cat' ? categories.find((c) => c._id === id)?.name : kind === 'shop' ? tr('Boutique') : '';
    onChange({ ...node, pageId: kind === 'page' ? id : '', categoryId: kind === 'cat' ? id : '', href: kind === 'shop' ? SHOP : value || node.href === SHOP ? '' : node.href, label: node.label || name || '', articles: kind === 'cat' ? node.articles : 0, subcategories: kind === 'cat' && node.subcategories });
  };
  const children = node.children ?? [];
  const setChildren = (list: Node[]) => onChange({ ...node, children: list });
  const name = node.label || tr('élément');
  const open = !folding.closed.has(node.id);
  const fold = <Button variant="ghost" icon={open ? <ChevronDown size={15} /> : <ChevronRight size={15} />} aria-expanded={open} aria-label={`${open ? tr('Réduire') : tr('Déplier')} ${name}`} title={open ? tr('Réduire') : tr('Déplier')} onClick={() => folding.toggle(node.id)} />;
  const actions = (
    <div className="row">
      <Button variant="ghost" icon={<ArrowUp size={15} />} aria-label={tr('Monter {name}', { name })} onClick={() => onMove(-1)} />
      <Button variant="ghost" icon={<ArrowDown size={15} />} aria-label={tr('Descendre {name}', { name })} onClick={() => onMove(1)} />
      {level < LEVELS && <Button variant="ghost" icon={<CornerDownRight size={15} />} aria-label={tr('Ajouter un sous-élément à {name}', { name })} title={tr('Ajouter un sous-élément')} onClick={() => setChildren([...children, level + 1 < LEVELS ? { ...leaf(), children: [] } : leaf()])} />}
      <Button variant="ghost" icon={<Trash2 size={15} />} aria-label={tr('Retirer {name}', { name })} onClick={onRemove} />
    </div>
  );
  const destination = target ? (options.find((o) => o.value === target)?.label ?? tr('Destination introuvable')) : node.href;
  return (
    <div className="menu-item">
      {open ? (
        <>
          <div className="menu-row">
            <div className="row">{fold}</div>
            <TextField label={tr('Libellé')} value={node.label} onChange={(label) => onChange({ ...node, label })} />
            <SelectField label={tr('Destination')} value={target} options={options} help={page && !page.published ? tr('Cette page n’est pas publiée : le lien reste caché.') : undefined} onChange={choose} />
            {target ? <span /> : <LinkInput label={tr('Adresse')} value={node.href} onChange={(href) => onChange({ ...node, href })} />}
            {actions}
          </div>
          <div className="menu-options">
            <SelectField label={tr('Visible par')} value={node.visibility} options={Object.entries(MENU_VISIBILITY).map(([value, label]) => ({ value, label: tr(label) }))} onChange={(v) => onChange({ ...node, visibility: v as MenuLeaf['visibility'] })} />
            <TextField label={tr('Description')} value={node.description ?? ''} help={level === 1 ? tr('Titre affiché en haut du panneau.') : node.categoryId ? tr('Affichée dans un panneau; vide : celle de la catégorie.') : tr('Affichée sous le lien dans un panneau.')} onChange={(description) => onChange({ ...node, description })} />
            <div className="menu-extra">
              {node.categoryId && level < LEVELS && <Toggle label={tr('Sous-catégories en sous-menu')} checked={Boolean(node.subcategories)} onChange={(subcategories) => onChange({ ...node, subcategories })} />}
              {node.categoryId && <NumberField label={tr('Articles en sous-menu')} help={tr('0 : simple lien vers la catégorie.')} min={0} max={20} value={node.articles} onChange={(articles) => onChange({ ...node, articles })} />}
              {level === 1 && (children.length > 0 || (node.categoryId && (node.articles > 0 || node.subcategories))) && (
                <SelectField label={tr('Présentation du sous-menu')} help={tr('Dans un menu horizontal.')} value={node.display ?? 'dropdown'} options={Object.entries(MENU_DISPLAY).map(([value, label]) => ({ value, label: tr(label) }))} onChange={(v) => onChange({ ...node, display: v as MenuItem['display'] })} />
              )}
              {tile && <ImageInput label={tr('Image de la carte')} value={node.image ?? ''} onChange={(image) => onChange({ ...node, image })} />}
            </div>
          </div>
        </>
      ) : (
        <div className="menu-summary">
          {fold}
          <strong>{node.label || tr('Sans libellé')}</strong>
          <span>{[destination, node.visibility !== 'all' && tr(MENU_VISIBILITY[node.visibility]), node.display && node.display !== 'dropdown' && tr(MENU_DISPLAY[node.display])].filter(Boolean).join(' · ')}</span>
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
    if (await confirmAction({ title: tr('Supprimer « {name} »?', { name: menu.name }), text: tr('Les blocs qui affichent ce menu deviendront vides.'), action: tr('Supprimer'), danger: true })) remove.mutate(menu._id, { onSuccess: done, onError: showError });
  };
};

function MenuForm({ menu, choices, canEdit }: { menu: Menu; choices: Choices; canEdit: boolean }) {
  const { d, setD, dirty, rev, saved, reload } = useDraft(menu);
  const navigate = useNavigate();
  const save = useAction((m: Menu) => api.put<Menu>(`/api/menus/${m._id}`, m), 'menus', 'editor');
  const remove = useRemoveMenu();
  const submit = (updatedAt = d.updatedAt) => {
    if (!canEdit || save.isPending) return;
    save.mutate({ ...d, updatedAt }, { onSuccess: (m) => { saved(m, d); toast(tr('Menu enregistré')); }, onError: (e) => void saveFailed(e, submit, async () => reload(await api.get<Menu>(`/api/menus/${menu._id}`))) });
  };
  const release = useUnsaved(dirty, () => submit());
  const items = (list: Node[]) => setD({ ...d, items: list as MenuItem[] });
  // À l'ouverture, les éléments enregistrés sont réduits; un élément ajouté ensuite arrive déplié.
  const [closed, setClosed] = useState<ReadonlySet<string>>(() => new Set(allIds(menu.items as Node[])));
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
      <PageHead title={d.name || tr('Menu')} intro={tr('Les changements enregistrés apparaissent tout de suite sur le site.')}>
        <OtherVersion collection="menus" doc={menu} />
        <Link className="btn" to="/menus">{tr('Tous les menus')}</Link>
        {canEdit && <Button variant="ghost" icon={<Trash2 size={15} />} onClick={() => void remove(menu, () => { release(); navigate('/menus'); })}>{tr('Supprimer le menu')}</Button>}
        {canEdit && <Button variant="primary" busy={save.isPending} disabled={!dirty} onClick={() => submit()}>{tr('Enregistrer')}</Button>}
      </PageHead>
      <section key={rev} className="card">
        <fieldset className="plain" disabled={!canEdit}>
          <TextField label={tr('Nom du menu')} value={d.name} onChange={(name) => setD({ ...d, name })} />
        </fieldset>
        {/* Hors du fieldset : replier reste possible en lecture seule. */}
        {d.items.length > 0 && (
          <div className="row menu-folding">
            <Button variant="ghost" icon={<ChevronsDownUp size={15} />} onClick={() => setClosed(new Set(allIds(d.items as Node[])))}>{tr('Tout réduire')}</Button>
            <Button variant="ghost" icon={<ChevronsUpDown size={15} />} onClick={() => setClosed(new Set())}>{tr('Tout déplier')}</Button>
          </div>
        )}
        <fieldset className="plain" disabled={!canEdit}>
          {d.items.map((item, i) => <ItemRow key={item.id} node={item} level={1} choices={choices} folding={folding} onChange={(x) => items(d.items.map((y) => (y.id === x.id ? x : y) as Node))} onMove={(by) => items(moveItem(d.items, i, by))} onRemove={() => items(d.items.filter((y) => y.id !== item.id))} />)}
          {canEdit && <Button icon={<Plus size={15} />} onClick={() => items([...d.items, { ...leaf(), display: 'dropdown', children: [] as MenuGroup[] }])}>{tr('Ajouter un élément')}</Button>}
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
  const canEdit = useCan('web');
  if (!menu.data || !pages.data || !categories.data) return <Loader query={menu.data ? (pages.data ? categories : pages) : menu}>{() => null}</Loader>;
  return (
    <DocLang value={menu.data.lang}>
      <MenuForm key={id} menu={menu.data} choices={{ pages: pages.data.filter((p) => p.kind === 'page' && !p.translationOf), categories: categories.data }} canEdit={canEdit} />
    </DocLang>
  );
}

export function Menus() {
  const menus = useApi<Menu[]>('menus');
  const canEdit = useCan('web');
  const navigate = useNavigate();
  const create = useAction(() => api.post<Menu>('/api/menus', { name: tr('Nouveau menu') }), 'menus', 'editor');
  const remove = useRemoveMenu();
  const second = useSecondLang();
  return (
    <>
      <PageHead title={tr('Menus')} intro={tr('Les liens de navigation du site. Pour qu’on trouve une nouvelle page, ajoutez-la à un menu.')}>{canEdit && <Button variant="primary" icon={<Plus size={16} />} busy={create.isPending} onClick={() => create.mutate(undefined, { onSuccess: (m) => navigate(`/menus/${m._id}`), onError: showError })}>{tr('Nouveau menu')}</Button>}</PageHead>
      <Loader query={menus}>
        {() => !menus.data!.length ? <Empty>{tr('Aucun menu. Créez-en un, puis affichez-le avec un bloc Menu.')}</Empty> : (
          <table>
            <thead><tr><th>{tr('Nom')}</th><th>{tr('Éléments')}</th><th>{tr('Modification')}</th>{second && <th>{tr('Traduction')}</th>}<th><span className="sr">{tr('Actions')}</span></th></tr></thead>
            <tbody>
              {menus.data!.filter((m) => !m.translationOf).map((m) => (
                <tr key={m._id}>
                  <td><Link to={`/menus/${m._id}`}>{m.name}</Link></td>
                  <td>{m.items.map((i) => i.label).join(', ')}</td>
                  <td>{fmtDate(m.updatedAt)}</td>
                  {second && <td><OtherVersion collection="menus" doc={m} removable /></td>}
                  <td className="row-actions">{canEdit && <Button variant="ghost" icon={<Trash2 size={16} />} aria-label={tr('Supprimer {name}', { name: m.name })} title={tr('Supprimer')} onClick={() => void remove(m)} />}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Loader>
    </>
  );
}
