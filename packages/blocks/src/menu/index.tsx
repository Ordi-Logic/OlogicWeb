import { createT } from '@ologic/shared';
import { msg } from '@ologic/shared';
import { z } from 'zod';
import { zImage, type Menu, type MenuGroup, type MenuItem, type MenuLeaf } from '@ologic/shared';
import { categoryHref, postsIn } from '../categories';
import { defineBlock, type RenderContext } from '../types';
import { imageProps, localHref, pageHref, Placeholder } from '../util';
import { AccountMenu } from './account';
import { CartLink } from './cart';

export interface MenuNode { key: string; label: string; href: string; description: string; image: string; display?: MenuItem['display']; children: MenuNode[] }

/** Traduit un menu en liens : adresses des pages et des catégories, sous-menus d'articles. */
export function menuNodes(menu: Menu, ctx: RenderContext): MenuNode[] {
  const post = (p: RenderContext['posts'][number], key: string): MenuNode => ({ key: `${key}-${p._id}`, label: p.title, href: localHref(ctx, `/articles/${p.slug}`), description: p.excerpt, image: p.cover, children: [] });

  /** Articles récents d'une catégorie, puis un groupe par sous-catégorie. */
  const articles = (categoryId: string, limit: number, key: string): MenuNode[] => {
    const subs = ctx.categories.filter((c) => c.parentId === categoryId);
    const own = postsIn(ctx, categoryId).filter((p) => !subs.some((s) => p.categories.includes(s._id)));
    const groups = subs.map((s) => ({ key: `${key}-${s._id}`, label: s.name, href: localHref(ctx, categoryHref(s)), description: s.description, image: '', children: postsIn(ctx, s._id).slice(0, limit).map((p) => post(p, `${key}-${s._id}`)) }));
    return [...own.slice(0, limit).map((p) => post(p, key)), ...groups.filter((g) => g.children.length)];
  };

  /** Toutes les sous-catégories, même vides, précédées des articles propres à la catégorie. */
  const subcategories = (categoryId: string, limit: number, key: string): MenuNode[] => {
    const subs = ctx.categories.filter((c) => c.parentId === categoryId);
    const own = postsIn(ctx, categoryId).filter((p) => !subs.some((s) => p.categories.includes(s._id)));
    return [
      ...own.slice(0, limit).map((p) => post(p, key)),
      ...subs.map((s) => ({ key: `${key}-${s._id}`, label: s.name, href: localHref(ctx, categoryHref(s)), description: s.description, image: '', children: postsIn(ctx, s._id).slice(0, limit).map((p) => post(p, `${key}-${s._id}`)) })),
    ];
  };

  const node = (item: MenuLeaf, children: MenuNode[]): MenuNode | null => {
    const page = item.pageId ? ctx.pages.find((p) => p._id === item.pageId || p.translationId === item.pageId) : undefined;
    const category = item.categoryId ? ctx.categories.find((c) => c._id === item.categoryId) : undefined;
    // Une page non publiée ou une catégorie supprimée ne doit pas produire de lien mort.
    if ((item.pageId && !page) || (item.categoryId && !category)) return null;
    const href = page ? pageHref(page) : category ? localHref(ctx, categoryHref(category)) : item.href === '/boutique' ? localHref(ctx, item.href) : item.href;
    const added = !category ? [] : item.subcategories ? subcategories(category._id, item.articles, item.id) : item.articles ? articles(category._id, item.articles, item.id) : [];
    return { key: item.id, label: item.label, href, description: item.description || category?.description || '', image: item.image ?? '', children: [...children, ...added] };
  };
  const list = <T extends MenuLeaf>(items: T[], make: (item: T) => MenuNode | null) => items.map(make).filter((n) => n !== null);

  return list<MenuItem>(menu.items, (item) => {
    const children = list<MenuGroup>(item.children, (group) => node(group, list<MenuLeaf>(group.children, (leaf) => node(leaf, []))));
    const made = node(item, children);
    return made && { ...made, display: item.display };
  });
}

/** Classes du sous-menu selon sa présentation; `mega` et `tiles` reprennent les colonnes du panneau. */
const DISPLAY_CLASS: Record<MenuItem['display'], string> = { dropdown: '', list: 'ol-detail', panel: 'ol-panel', mega: 'ol-panel ol-mega', cards: 'ol-panel ol-tiles', tabs: 'ol-tabs' };
/** Présentations qui affichent la description de l'élément principal en titre. */
const TITLED = new Set<MenuItem['display']>(['panel', 'mega', 'cards', 'tabs']);

/** `toggles` ajoute les boutons d'ouverture des sous-menus, au toucher et au clavier, et les images des cartes. */
export function MenuLinks({ menuId, ctx, toggles, accordion, idPrefix = '' }: { menuId: string; ctx: RenderContext; toggles?: boolean; accordion?: boolean; idPrefix?: string }) {
  const menu = ctx.menus.find((m) => m._id === menuId);
  if (!menu) return null;
  const current = (n: MenuNode): boolean => n.href === ctx.path || n.children.some(current);
  const link = (n: MenuNode, image?: boolean) => {
    const content = image && n.image ? <><img {...imageProps(ctx, n.image, '14rem')} alt="" loading="lazy" />{n.label}</> : n.label;
    return n.href ? <a href={n.href} aria-current={n.href === ctx.path ? 'page' : undefined}>{content}</a> : <span>{content}</span>;
  };
  const about = (n: MenuNode) => n.description && <p className="ol-menu-desc">{n.description}</p>;
  /** `parent` : présentation du sous-menu dont `nodes` est le premier étage. */
  const list = (nodes: MenuNode[], id?: string, heading?: string, parent?: MenuItem['display']) => {
    const firstTab = parent === 'tabs' ? nodes.find((n) => n.children.length) : undefined;
    const image = toggles && parent === 'cards';
    return (
      <ul id={id}>
        {heading && <li className="ol-panel-head">{heading}</li>}
        {nodes.map((n) => {
          if (!n.children.length) return <li key={n.key}>{link(n, image)}{about(n)}</li>;
          const sub = `sm-${idPrefix}-${n.key}`;
          const titled = n.display !== undefined && TITLED.has(n.display);
          const open = accordion && current(n);
          const classes = ['has-children', n.display && DISPLAY_CLASS[n.display], n === firstTab && 'ol-tab-first', open && 'is-open'].filter(Boolean).join(' ');
          return (
            <li key={n.key} className={classes}>
              <div className="ol-menu-item">
                {link(n, image)}
                {toggles && <button type="button" className="ol-sub-toggle" aria-expanded={open ? 'true' : 'false'} aria-controls={sub} aria-label={createT(ctx.lang)('Sous-menu {label}', { label: n.label })} />}
              </div>
              {!titled && about(n)}
              {list(n.children, sub, titled ? n.description : '', n.display)}
            </li>
          );
        })}
      </ul>
    );
  };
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
    submenu: z.enum(['open', 'sections', 'accordion', 'flyout']).default('open'),
    openOn: z.enum(['hover', 'click']).default('hover'),
    align: z.enum(['auto', 'left', 'center', 'right', 'justify']).default('auto'),
    linkStyle: z.enum(['underline', 'pill', 'boxed', 'divided']).default('underline'),
    dropBackground: z.enum(['page', 'surface', 'primary']).default('page'),
    dropFrame: z.enum(['both', 'border', 'shadow', 'accent']).default('both'),
    collapse: z.boolean().default(true),
    collapseOn: z.enum(['mobile', 'tablet', 'always']).default('mobile'),
    togglePosition: z.enum(['auto', 'left', 'right']).default('auto'),
    showAccount: z.boolean().default(false),
    showCart: z.boolean().default(false),
  }),
  defaults: { menuId: '', orientation: 'horizontal', submenu: 'open', openOn: 'hover', align: 'auto', linkStyle: 'underline', dropBackground: 'page', dropFrame: 'both', logo: '', showSiteName: false, collapse: true, collapseOn: 'mobile', togglePosition: 'auto', showAccount: false, showCart: false },
  defaultSpan: 12,
  fields: [
    { key: 'menuId', label: 'Menu à afficher', kind: 'menu' },
    { key: 'orientation', label: 'Orientation', kind: 'select', options: [{ value: 'horizontal', label: 'Horizontale' }, { value: 'vertical', label: 'Verticale' }] },
    { key: 'submenu', label: 'Sous-menus', kind: 'select', when: { key: 'orientation', is: 'vertical' }, options: [{ value: 'open', label: 'Toujours dépliés' }, { value: 'sections', label: 'Sections titrées' }, { value: 'accordion', label: 'Accordéon' }, { value: 'flyout', label: 'Volet sur le côté' }] },
    { key: 'openOn', label: 'Ouverture des sous-menus', kind: 'select', options: [{ value: 'hover', label: 'Au survol' }, { value: 'click', label: 'Au clic' }] },
    { key: 'align', label: 'Alignement des liens', kind: 'select', when: { key: 'orientation', is: 'horizontal' }, options: [{ value: 'auto', label: 'Automatique' }, { value: 'left', label: 'À gauche' }, { value: 'center', label: 'Au centre' }, { value: 'right', label: 'À droite' }, { value: 'justify', label: 'Répartis sur la largeur' }] },
    { key: 'linkStyle', label: 'Style des liens', kind: 'select', options: [{ value: 'underline', label: 'Souligné' }, { value: 'pill', label: 'Pastille' }, { value: 'boxed', label: 'Encadré' }, { value: 'divided', label: 'Séparateurs' }] },
    { key: 'dropBackground', label: 'Fond des sous-menus', kind: 'select', options: [{ value: 'page', label: 'Fond du site' }, { value: 'surface', label: 'Surface' }, { value: 'primary', label: 'Couleur principale' }] },
    { key: 'dropFrame', label: 'Cadre des sous-menus', kind: 'select', options: [{ value: 'both', label: 'Bordure et ombre' }, { value: 'border', label: 'Bordure seule' }, { value: 'shadow', label: 'Ombre seule' }, { value: 'accent', label: 'Ligne colorée en haut' }] },
    { key: 'logo', label: 'Logo', kind: 'image', help: 'Affiché à gauche de la barre; mène à l’accueil.' },
    { key: 'showSiteName', label: 'Afficher le nom du site', kind: 'toggle' },
    { key: 'collapse', label: 'Bouton menu', kind: 'toggle', help: 'Les liens se replient derrière un bouton.' },
    { key: 'collapseOn', label: 'Écrans', kind: 'select', when: { key: 'collapse', is: true }, options: [{ value: 'mobile', label: 'Sur mobile' }, { value: 'tablet', label: 'Sur tablette et mobile' }, { value: 'always', label: 'Toujours' }] },
    { key: 'togglePosition', label: 'Position du bouton', kind: 'select', when: { key: 'collapse', is: true }, options: [{ value: 'auto', label: 'Automatique' }, { value: 'left', label: 'À gauche' }, { value: 'right', label: 'À droite' }] },
    { key: 'showCart', label: 'Icône du panier', kind: 'toggle', help: 'Affichée avec le nombre d’articles quand le panier en contient.' },
    { key: 'showAccount', label: 'Icône de compte', kind: 'toggle', help: 'Connexion, inscription, profil et déconnexion.' },
  ],
  render: ({ props, ctx, blockId }) => {
    const vertical = props.orientation === 'vertical';
    // Les réglages par défaut n'ajoutent aucune classe.
    const classes = [
      'ol-menu',
      `ol-menu-${props.orientation}`,
      props.collapse && 'ol-menu-collapse',
      props.collapse && props.collapseOn !== 'mobile' && `ol-collapse-${props.collapseOn}`,
      props.collapse && props.togglePosition !== 'auto' && `ol-toggle-${props.togglePosition}`,
      vertical && props.submenu !== 'open' && `ol-menu-${props.submenu}`,
      props.openOn === 'click' && 'ol-open-click',
      !vertical && props.align !== 'auto' && `ol-align-${props.align}`,
      props.linkStyle !== 'underline' && `ol-links-${props.linkStyle}`,
      props.dropBackground !== 'page' && `ol-drop-${props.dropBackground}`,
      props.dropFrame !== 'both' && `ol-frame-${props.dropFrame}`,
    ].filter(Boolean).join(' ');
    return (
      <div className={classes}>
        {(props.logo || props.showSiteName) && (
          <a className="ol-brand" href={localHref(ctx, '/')}>
            {/* À côté du nom, le logo est décoratif; seul, il nomme le lien. */}
            {props.logo && <img {...imageProps(ctx, props.logo, '12rem')} alt={props.showSiteName ? '' : ctx.siteName} />}
            {props.showSiteName && ctx.siteName}
          </a>
        )}
        {props.collapse && <button type="button" className="ol-menu-toggle" aria-expanded="false" aria-controls={`nav-${blockId}`} aria-label="Menu">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16" /></svg>
        </button>}
        <nav id={`nav-${blockId}`} aria-label={ctx.menus.find((m) => m._id === props.menuId)?.name ?? 'Menu'}>
          <MenuLinks menuId={props.menuId} ctx={ctx} toggles accordion={vertical && props.submenu === 'accordion'} idPrefix={blockId} />
          {!ctx.menus.some((m) => m._id === props.menuId) && <Placeholder ctx={ctx} text={msg('Choisissez un menu dans le panneau Contenu')} />}
        </nav>
        {props.showCart && <CartLink ctx={ctx} />}
        {props.showAccount && <AccountMenu ctx={ctx} />}
      </div>
    );
  },
});
