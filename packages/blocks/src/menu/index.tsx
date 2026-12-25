import { z } from 'zod';
import type { MenuItem } from '@ologic/shared';
import { defineBlock, type RenderContext } from '../types';
import { pageHref, Placeholder } from '../util';

export function MenuLinks({ menuId, ctx }: { menuId: string; ctx: RenderContext }) {
  const menu = ctx.menus.find((m) => m._id === menuId);
  if (!menu) return null;
  const link = (item: Pick<MenuItem, 'label' | 'href' | 'pageId'>) => {
    const page = item.pageId ? ctx.pages.find((p) => p._id === item.pageId) : undefined;
    // Une page liée mais non publiée ne doit pas produire de lien mort.
    if (item.pageId && !page) return null;
    const href = page ? pageHref(page) : item.href;
    return href ? <a href={href} aria-current={href === ctx.path ? 'page' : undefined}>{item.label}</a> : <span>{item.label}</span>;
  };
  return (
    <ul>
      {menu.items.map((item) => {
        const main = link(item);
        if (!main) return null;
        return (
          <li key={item.id} className={item.children.length ? 'has-children' : undefined}>
            {main}
            {item.children.length > 0 && <ul>{item.children.map((c) => { const l = link(c); return l && <li key={c.id}>{l}</li>; })}</ul>}
          </li>
        );
      })}
    </ul>
  );
}

export const menu = defineBlock({
  type: 'menu',
  label: 'Menu',
  icon: 'Menu',
  description: 'Navigation du site',
  schema: z.object({
    menuId: z.string().max(64).default(''),
    orientation: z.enum(['horizontal', 'vertical']).default('horizontal'),
    showSiteName: z.boolean().default(false),
    collapse: z.boolean().default(true),
  }),
  defaults: { menuId: '', orientation: 'horizontal', showSiteName: false, collapse: true },
  defaultSpan: 12,
  fields: [
    { key: 'menuId', label: 'Menu à afficher', kind: 'menu' },
    { key: 'orientation', label: 'Orientation', kind: 'select', options: [{ value: 'horizontal', label: 'Horizontale' }, { value: 'vertical', label: 'Verticale' }] },
    { key: 'showSiteName', label: 'Afficher le nom du site', kind: 'toggle' },
    { key: 'collapse', label: 'Replier sur mobile', kind: 'toggle' },
  ],
  render: ({ props, ctx, blockId }) => (
    <div className={`ol-menu ol-menu-${props.orientation}${props.collapse ? ' ol-menu-collapse' : ''}`}>
      {props.showSiteName && <a className="ol-brand" href="/">{ctx.siteName}</a>}
      {props.collapse && <button type="button" className="ol-menu-toggle" aria-expanded="false" aria-controls={`nav-${blockId}`}>Menu</button>}
      <nav id={`nav-${blockId}`} aria-label={ctx.menus.find((m) => m._id === props.menuId)?.name ?? 'Menu'}>
        <MenuLinks menuId={props.menuId} ctx={ctx} />
        {!ctx.menus.some((m) => m._id === props.menuId) && <Placeholder ctx={ctx}>Choisissez un menu dans le panneau Contenu</Placeholder>}
      </nav>
    </div>
  ),
});
