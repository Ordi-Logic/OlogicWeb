import { z } from 'zod';
import { zImage, type Menu, type MenuGroup, type MenuItem, type MenuLeaf } from '@ologic/shared';
import { categoryHref, postsIn } from '../categories';
import { defineBlock, type RenderContext } from '../types';
import { imageProps, pageHref, Placeholder } from '../util';
import { AccountMenu } from './account';

export interface MenuNode { key: string; label: string; href: string; description: string; panel?: boolean; children: MenuNode[] }

/** Traduit un menu en liens : adresses des pages et des catégories, sous-menus d'articles. */
export function menuNodes(menu: Menu, ctx: RenderContext): MenuNode[] {
  const post = (p: RenderContext['posts'][number], key: string): MenuNode => ({ key: `${key}-${p._id}`, label: p.title, href: `/articles/${p.slug}`, description: p.excerpt, children: [] });

  /** Articles récents d'une catégorie, puis un groupe par sous-catégorie. */
  const articles = (categoryId: string, limit: number, key: string): MenuNode[] => {
    const subs = ctx.categories.filter((c) => c.parentId === categoryId);
    const own = postsIn(ctx, categoryId).filter((p) => !subs.some((s) => p.categories.includes(s._id)));
    const groups = subs.map((s) => ({ key: `${key}-${s._id}`, label: s.name, href: categoryHref(s), description: s.description, children: postsIn(ctx, s._id).slice(0, limit).map((p) => post(p, `${key}-${s._id}`)) }));
    return [...own.slice(0, limit).map((p) => post(p, key)), ...groups.filter((g) => g.children.length)];
  };

  /** Toutes les sous-catégories, même vides, précédées des articles propres à la catégorie. */
  const subcategories = (categoryId: string, limit: number, key: string): MenuNode[] => {
    const subs = ctx.categories.filter((c) => c.parentId === categoryId);
    const own = postsIn(ctx, categoryId).filter((p) => !subs.some((s) => p.categories.includes(s._id)));
    return [
      ...own.slice(0, limit).map((p) => post(p, key)),
      ...subs.map((s) => ({ key: `${key}-${s._id}`, label: s.name, href: categoryHref(s), description: s.description, children: postsIn(ctx, s._id).slice(0, limit).map((p) => post(p, `${key}-${s._id}`)) })),
    ];
  };

  const node = (item: MenuLeaf, children: MenuNode[]): MenuNode | null => {
    const page = item.pageId ? ctx.pages.find((p) => p._id === item.pageId) : undefined;
    const category = item.categoryId ? ctx.categories.find((c) => c._id === item.categoryId) : undefined;
    // Une page non publiée ou une catégorie supprimée ne doit pas produire de lien mort.
    if ((item.pageId && !page) || (item.categoryId && !category)) return null;
    const href = page ? pageHref(page) : category ? categoryHref(category) : item.href;
    const added = !category ? [] : item.subcategories ? subcategories(category._id, item.articles, item.id) : item.articles ? articles(category._id, item.articles, item.id) : [];
    return { key: item.id, label: item.label, href, description: item.description || category?.description || '', children: [...children, ...added] };
  };
  const list = <T extends MenuLeaf>(items: T[], make: (item: T) => MenuNode | null) => items.map(make).filter((n) => n !== null);

  return list<MenuItem>(menu.items, (item) => {
    const children = list<MenuGroup>(item.children, (group) => node(group, list<MenuLeaf>(group.children, (leaf) => node(leaf, []))));
    const made = node(item, children);
    return made && { ...made, panel: item.display === 'panel' };
  });
}

/** `toggles` ajoute les boutons d'ouverture des sous-menus, au toucher et au clavier. */
export function MenuLinks({ menuId, ctx, toggles, idPrefix = '' }: { menuId: string; ctx: RenderContext; toggles?: boolean; idPrefix?: string }) {
  const menu = ctx.menus.find((m) => m._id === menuId);
  if (!menu) return null;
  const link = (n: MenuNode) => (n.href ? <a href={n.href} aria-current={n.href === ctx.path ? 'page' : undefined}>{n.label}</a> : <span>{n.label}</span>);
  const about = (n: MenuNode) => n.description && <p className="ol-menu-desc">{n.description}</p>;
  const list = (nodes: MenuNode[], id?: string, heading?: string) => (
    <ul id={id}>
      {heading && <li className="ol-panel-head">{heading}</li>}
      {nodes.map((n) => {
        if (!n.children.length) return <li key={n.key}>{link(n)}{about(n)}</li>;
        const sub = `sm-${idPrefix}-${n.key}`;
        return (
          <li key={n.key} className={n.panel ? 'has-children ol-panel' : 'has-children'}>
            <div className="ol-menu-item">
              {link(n)}
              {toggles && <button type="button" className="ol-sub-toggle" aria-expanded="false" aria-controls={sub} aria-label={`Sous-menu ${n.label}`} />}
            </div>
            {!n.panel && about(n)}
            {list(n.children, sub, n.panel ? n.description : '')}
          </li>
        );
      })}
    </ul>
  );
  return list(menuNodes(menu, ctx));
}

export const menu = defineBlock({
  type: 'menu',
  label: 'Menu',
  icon: 'Menu',
  description: 'Navigation du site',
  schema: z.object({
    menuId: z.string().max(64).default(''),
    orientation: z.enum(['horizontal', 'vertical']).default('horizontal'),
    logo: zImage.default(''),
    showSiteName: z.boolean().default(false),
    collapse: z.boolean().default(true),
    showAccount: z.boolean().default(false),
  }),
  defaults: { menuId: '', orientation: 'horizontal', logo: '', showSiteName: false, collapse: true, showAccount: false },
  defaultSpan: 12,
  fields: [
    { key: 'menuId', label: 'Menu à afficher', kind: 'menu' },
    { key: 'orientation', label: 'Orientation', kind: 'select', options: [{ value: 'horizontal', label: 'Horizontale' }, { value: 'vertical', label: 'Verticale' }] },
    { key: 'logo', label: 'Logo', kind: 'image', help: 'Affiché à gauche de la barre; mène à l’accueil.' },
    { key: 'showSiteName', label: 'Afficher le nom du site', kind: 'toggle' },
    { key: 'collapse', label: 'Replier sur mobile', kind: 'toggle' },
    { key: 'showAccount', label: 'Icône de compte', kind: 'toggle', help: 'Connexion, inscription, profil et déconnexion.' },
  ],
  render: ({ props, ctx, blockId }) => (
    <div className={`ol-menu ol-menu-${props.orientation}${props.collapse ? ' ol-menu-collapse' : ''}`}>
      {(props.logo || props.showSiteName) && (
        <a className="ol-brand" href="/">
          {/* À côté du nom, le logo est décoratif; seul, il nomme le lien. */}
          {props.logo && <img {...imageProps(ctx, props.logo, '12rem')} alt={props.showSiteName ? '' : ctx.siteName} />}
          {props.showSiteName && ctx.siteName}
        </a>
      )}
      {props.collapse && <button type="button" className="ol-menu-toggle" aria-expanded="false" aria-controls={`nav-${blockId}`}>Menu</button>}
      <nav id={`nav-${blockId}`} aria-label={ctx.menus.find((m) => m._id === props.menuId)?.name ?? 'Menu'}>
        <MenuLinks menuId={props.menuId} ctx={ctx} toggles idPrefix={blockId} />
        {!ctx.menus.some((m) => m._id === props.menuId) && <Placeholder ctx={ctx}>Choisissez un menu dans le panneau Contenu</Placeholder>}
      </nav>
      {props.showAccount && <AccountMenu ctx={ctx} />}
    </div>
  ),
});
