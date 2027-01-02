import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, ClipboardCopy, ClipboardPaste, Copy, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Guard, templateProps } from '@ologic/blocks';
import { BLOCKS, getBlock } from '../catalog';
import { childrenOf, dropOrphans, newId, TABS_TYPE, tabsOf, type Block, type BlockTemplate, type Layout, type Parent, type Post, type Tab } from '@ologic/shared';
import { useApi } from '../api';
import { copyClip, freshBlocks, freshTree, useClipboard } from '../editor/clipboard';
import { newBlock } from '../editor/ops';
import { PropFields } from '../editor/PropFields';
import { Button, confirmAction, moveItem } from '../ui';
import { TemplateBlockFields } from './TemplateForm';
import { tr } from '../i18n';

/** Sans intérêt dans un article (navigation, connexion) ou sans réglage possible hors de l'éditeur visuel (données liées). */
const EXCLUDED = new Set(['modele', 'menu', 'footer', 'login', 'datalist', 'table']);

const place = (row: number) => ({ desktop: { col: 1, span: 12, row, rowSpan: 1 } });
const create = (type: string, props: Record<string, unknown> = {}): Block => {
  const block = newBlock(type, place(1).desktop);
  return { ...block, props: { ...block.props, ...props } };
};

/** Les blocs d'un article, dans l'ordre. Le texte d'un article antérieur aux blocs devient un paragraphe. */
export function postBlocks(post: Pick<Post, 'html' | 'layout'>): Block[] {
  const blocks = post.layout.sections.flatMap((s) => s.blocks);
  return blocks.length || !post.html ? blocks : [create('paragraph', { html: post.html })];
}

/** Une section unique, les blocs empilés en pleine largeur, chaque onglet à part. */
export const postLayout = (blocks: Block[], previous: Layout): Layout => {
  const section = previous.sections[0] ?? { id: newId(), name: '', zones: [], width: 'contained' as const, style: {}, blocks: [] };
  const rows = new Map<string, number>();
  const next = (b: Block) => {
    const key = b.parent ? `${b.parent.id}/${b.parent.tab}` : '';
    rows.set(key, (rows.get(key) ?? 0) + 1);
    return rows.get(key)!;
  };
  return { sections: [{ ...section, blocks: blocks.map((b) => ({ ...b, layout: place(next(b)) })) }] };
};

const inTabs = (blocks: Block[], id: string) => blocks.filter((b) => b.parent?.id === id);

/** `parent` : la liste d'un onglet. `blocks` et `onChange` portent toujours sur tous les blocs de l'article. */
export function BlockList({ blocks, canEdit, onChange, parent }: { blocks: Block[]; canEdit: boolean; onChange: (fn: (blocks: Block[]) => Block[]) => void; parent?: Parent }) {
  const templates = useApi<BlockTemplate[]>('blockTemplates').data ?? [];
  const [closed, setClosed] = useState<Set<string>>(new Set());
  const toggle = (id: string) => setClosed((s) => { const next = new Set(s); if (!next.delete(id)) next.add(id); return next; });
  const shown = childrenOf(blocks, parent);
  const setProps = (id: string, fn: (props: Record<string, unknown>) => Record<string, unknown>) => onChange((list) => list.map((b) => (b.id === id ? { ...b, props: fn(b.props) } : b)));
  const add = (block: Block) => onChange((list) => [...list, { ...block, ...(parent && { parent }) }]);
  /** Échange avec le voisin de la même liste. */
  const move = (i: number, by: number) => onChange((list) => {
    const other = shown[i + by];
    return other ? moveItem(list, list.findIndex((b) => b.id === shown[i]!.id), list.findIndex((b) => b.id === other.id) - list.findIndex((b) => b.id === shown[i]!.id)) : list;
  });
  const setProp = async (block: Block, key: string, value: unknown) => {
    if (block.type === TABS_TYPE && key === 'tabs') {
      const kept = new Set((value as Tab[]).map((t) => t.id));
      if (inTabs(blocks, block.id).some((b) => !kept.has(b.parent!.tab)) && !(await confirmAction({ title: tr('Retirer l’onglet?'), text: tr('Les blocs de cet onglet seront retirés avec lui.'), action: tr('Retirer'), danger: true }))) return;
    }
    onChange((list) => dropOrphans(list.map((b) => (b.id === block.id ? { ...b, props: { ...b.props, [key]: value } } : b))));
  };
  const clip = useClipboard((s) => s.clip);
  // D'une page, seuls passent les blocs qu'un article accepte, sans leurs données liées, qui ne se régleraient pas ici.
  const accepted = (b: Block) => (b.type === 'modele' || !EXCLUDED.has(b.type)) && !(parent && b.type === TABS_TYPE);
  const copied = clip?.kind === 'block' ? [clip.block, ...(clip.children ?? [])] : (clip?.section.blocks ?? []);
  const pasted = dropOrphans(copied.filter(accepted).map((b) => (clip?.kind === 'block' && b.id === clip.block.id ? { ...b, parent: undefined } : b)));
  const paste = () => onChange((list) => [...list, ...freshBlocks(pasted).map((b) => ({ ...b, binding: null, parent: b.parent ?? parent }))]);

  return (
    <div className="block-list">
      {shown.map((b, i) => {
        const def = getBlock(b.type);
        const label = (b.type === 'modele' && templates.find((t) => t._id === b.props.templateId)?.name) || def?.label || b.type;
        const open = !closed.has(b.id);
        const name = tr('{label} (bloc {n})', { label, n: i + 1 });
        return (
          <section key={b.id} className="block-item" aria-label={name} data-type={b.type}>
            <header>
              <button type="button" className="block-name" aria-expanded={open} onClick={() => toggle(b.id)}>{open ? <ChevronDown size={16} /> : <ChevronRight size={16} />}{label}</button>
              {canEdit && (
                <span className="row">
                  <Button variant="ghost" icon={<ArrowUp size={15} />} aria-label={tr('Monter : {name}', { name })} title={tr('Monter')} disabled={!i} onClick={() => move(i, -1)} />
                  <Button variant="ghost" icon={<ArrowDown size={15} />} aria-label={tr('Descendre : {name}', { name })} title={tr('Descendre')} disabled={i === shown.length - 1} onClick={() => move(i, 1)} />
                  <Button variant="ghost" icon={<Copy size={15} />} aria-label={tr('Dupliquer : {name}', { name })} title={tr('Dupliquer')} onClick={() => onChange((list) => list.toSpliced(list.findIndex((x) => x.id === b.id) + 1, 0, ...freshTree(b, inTabs(list, b.id))))} />
                  <Button variant="ghost" icon={<ClipboardCopy size={15} />} aria-label={tr('Copier : {name}', { name })} title={tr('Copier')} onClick={() => copyClip({ kind: 'block', block: b, children: inTabs(blocks, b.id) })} />
                  <Button variant="ghost" icon={<Trash2 size={15} />} aria-label={tr('Retirer : {name}', { name })} title={tr('Retirer')} onClick={() => onChange((list) => list.filter((x) => x.id !== b.id && x.parent?.id !== b.id))} />
                </span>
              )}
            </header>
            {open && (
              <div className="block-body">
                <Guard watch={[b]} fallback={<p className="hint">{tr('Les réglages de ce bloc ne peuvent pas être affichés.')}</p>}>
                {b.type === 'modele' ? <TemplateBlockFields props={b.props} readOnly={!canEdit} onChange={(props) => setProps(b.id, () => props)} />
                  : def && <PropFields def={def} props={b.props} blockId={b.id} readOnly={!canEdit} onChange={(k, v) => void setProp(b, k, v)} />}
                </Guard>
                {b.type === TABS_TYPE && tabsOf(b).map((t, n) => (
                  <details key={t.id} className="block-tab">
                    <summary>{t.label || tr('Onglet {n}', { n: n + 1 })} <span className="tag">{tr('Blocs : {n}', { n: childrenOf(blocks, { id: b.id, tab: t.id }).length })}</span></summary>
                    <BlockList blocks={blocks} canEdit={canEdit} onChange={onChange} parent={{ id: b.id, tab: t.id }} />
                  </details>
                ))}
              </div>
            )}
          </section>
        );
      })}
      {canEdit && (
        <fieldset className="block-add">
          <legend>{tr('Ajouter un bloc')}</legend>
          {pasted.length > 0 && <Button icon={<ClipboardPaste size={15} />} onClick={paste}>{tr('Coller')}</Button>}
          {BLOCKS.filter((d) => !EXCLUDED.has(d.type) && !(parent && d.type === TABS_TYPE)).map((d) => <Button key={d.type} title={d.description} onClick={() => add(create(d.type, d.type === 'paragraph' ? { html: '' } : {}))}>{d.label}</Button>)}
          {templates.filter((t) => !t.translationOf).map((t) => <Button key={t._id} variant="primary" title={t.description} onClick={() => add(create('modele', templateProps(t, {})))}>{t.name}</Button>)}
        </fieldset>
      )}
    </div>
  );
}
