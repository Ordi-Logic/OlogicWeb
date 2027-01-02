import { msg, TABS_TYPE, translate, zId } from '@ologic/shared';
import { z } from 'zod';
import { defineBlock } from '../types';
import { Placeholder } from '../util';

const zTab = z.object({ id: zId, label: z.string().max(100).default('') });

/** Le contenu des onglets n'est pas dans les propriétés : ce sont des blocs de la section, affichés par `slot`. */
export const tabs = defineBlock({
  type: TABS_TYPE,
  label: 'Onglets',
  icon: 'PanelsTopLeft',
  description: 'Des onglets, chacun avec ses propres blocs',
  schema: z.object({
    tabs: z.array(zTab).max(20).default([]).refine((list) => new Set(list.map((t) => t.id)).size === list.length, 'Identifiant en double'),
  }),
  defaults: { tabs: [{ id: 't1', label: 'Premier onglet' }, { id: 't2', label: 'Deuxième onglet' }] },
  defaultSpan: 12,
  fields: [
    { key: 'tabs', label: 'Onglets', help: 'Ajoutez des blocs dans chaque onglet.', kind: 'items', itemLabel: 'Onglet', idKey: 'id', empty: { label: '' }, fields: [{ key: 'label', label: 'Titre', kind: 'text' }] },
  ],
  render: ({ props, ctx, blockId, slot }) => {
    if (!props.tabs.length) return <Placeholder ctx={ctx} text={msg('Ajoutez un onglet dans le panneau Contenu')} />;
    const open = props.tabs.find((t) => t.id === ctx.openTabs?.[blockId])?.id ?? props.tabs[0].id;
    const items = props.tabs.map((t, n) => ({ ...t, label: t.label || translate(ctx.lang, msg('Onglet {n}'), { n: n + 1 }), tabId: `tab-${blockId}-${t.id}`, panelId: `panel-${blockId}-${t.id}` }));
    return (
      <div className="ol-tabset">
        <div className="ol-tablist" role="tablist">
          {items.map((t) => <button key={t.id} type="button" role="tab" id={t.tabId} aria-controls={t.panelId} aria-selected={t.id === open} tabIndex={t.id === open ? 0 : -1} data-tab={t.id}>{t.label}</button>)}
        </div>
        {items.map((t) => (
          <div key={t.id} role="tabpanel" id={t.panelId} aria-labelledby={t.tabId} data-off={t.id === open ? undefined : ''}>
            {/* Sans JavaScript, les panneaux se suivent : chacun garde son titre. */}
            <p className="ol-tab-title">{t.label}</p>
            {slot?.(t.id)}
          </div>
        ))}
      </div>
    );
  },
});
