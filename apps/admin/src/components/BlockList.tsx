import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, ClipboardCopy, ClipboardPaste, Copy, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Guard, templateProps } from '@ologic/blocks';
import { BLOCKS, getBlock } from '../catalog';
import { newId, type Block, type BlockTemplate, type Layout, type Post } from '@ologic/shared';
import { useApi } from '../api';
import { copyClip, freshBlock, useClipboard } from '../editor/clipboard';
import { newBlock } from '../editor/ops';
import { PropFields } from '../editor/PropFields';
import { Button, moveItem } from '../ui';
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

/** Une section unique, les blocs empilés en pleine largeur. */
export const postLayout = (blocks: Block[], previous: Layout): Layout => {
  const section = previous.sections[0] ?? { id: newId(), name: '', zones: [], width: 'contained' as const, style: {}, blocks: [] };
  return { sections: [{ ...section, blocks: blocks.map((b, i) => ({ ...b, layout: place(i + 1) })) }] };
};

export function BlockList({ blocks, canEdit, onChange }: { blocks: Block[]; canEdit: boolean; onChange: (fn: (blocks: Block[]) => Block[]) => void }) {
  const templates = useApi<BlockTemplate[]>('blockTemplates').data ?? [];
  const [closed, setClosed] = useState<Set<string>>(new Set());
  const toggle = (id: string) => setClosed((s) => { const next = new Set(s); if (!next.delete(id)) next.add(id); return next; });
  const setProps = (id: string, fn: (props: Record<string, unknown>) => Record<string, unknown>) => onChange((list) => list.map((b) => (b.id === id ? { ...b, props: fn(b.props) } : b)));
  const add = (block: Block) => onChange((list) => [...list, block]);
  const clip = useClipboard((s) => s.clip);
  // D'une page, seuls passent les blocs qu'un article accepte, sans leurs données liées, qui ne se régleraient pas ici.
  const pasted = (clip?.kind === 'block' ? [clip.block] : (clip?.section.blocks ?? [])).filter((b) => b.type === 'modele' || !EXCLUDED.has(b.type));
  const paste = () => onChange((list) => [...list, ...pasted.map((b) => ({ ...freshBlock(b), binding: null }))]);

  return (
    <div className="block-list">
      {blocks.map((b, i) => {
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
                  <Button variant="ghost" icon={<ArrowUp size={15} />} aria-label={tr('Monter : {name}', { name })} title={tr('Monter')} disabled={!i} onClick={() => onChange((list) => moveItem(list, i, -1))} />
                  <Button variant="ghost" icon={<ArrowDown size={15} />} aria-label={tr('Descendre : {name}', { name })} title={tr('Descendre')} disabled={i === blocks.length - 1} onClick={() => onChange((list) => moveItem(list, i, 1))} />
                  <Button variant="ghost" icon={<Copy size={15} />} aria-label={tr('Dupliquer : {name}', { name })} title={tr('Dupliquer')} onClick={() => onChange((list) => list.toSpliced(i + 1, 0, { ...structuredClone(b), id: newId() }))} />
                  <Button variant="ghost" icon={<ClipboardCopy size={15} />} aria-label={tr('Copier : {name}', { name })} title={tr('Copier')} onClick={() => copyClip({ kind: 'block', block: b })} />
                  <Button variant="ghost" icon={<Trash2 size={15} />} aria-label={tr('Retirer : {name}', { name })} title={tr('Retirer')} onClick={() => onChange((list) => list.filter((x) => x.id !== b.id))} />
                </span>
              )}
            </header>
            {open && (
              <div className="block-body">
                <Guard watch={[b]} fallback={<p className="hint">{tr('Les réglages de ce bloc ne peuvent pas être affichés.')}</p>}>
                {b.type === 'modele' ? <TemplateBlockFields props={b.props} readOnly={!canEdit} onChange={(props) => setProps(b.id, () => props)} />
                  : def && <PropFields def={def} props={b.props} blockId={b.id} readOnly={!canEdit} onChange={(k, v) => setProps(b.id, (props) => ({ ...props, [k]: v }))} />}
                </Guard>
              </div>
            )}
          </section>
        );
      })}
      {canEdit && (
        <fieldset className="block-add">
          <legend>{tr('Ajouter un bloc')}</legend>
          {pasted.length > 0 && <Button icon={<ClipboardPaste size={15} />} onClick={paste}>{tr('Coller')}</Button>}
          {BLOCKS.filter((d) => !EXCLUDED.has(d.type)).map((d) => <Button key={d.type} title={d.description} onClick={() => add(create(d.type, d.type === 'paragraph' ? { html: '' } : {}))}>{d.label}</Button>)}
          {templates.filter((t) => !t.translationOf).map((t) => <Button key={t._id} variant="primary" title={t.description} onClick={() => add(create('modele', templateProps(t, {})))}>{t.name}</Button>)}
        </fieldset>
      )}
    </div>
  );
}
