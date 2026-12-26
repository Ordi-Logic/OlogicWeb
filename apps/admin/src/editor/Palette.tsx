import { Box, ClipboardList, Database, GalleryHorizontal, Heading, Image, LayoutGrid, ListCollapse, ListTree, Menu, Minus, Newspaper, PanelBottom, PanelTop, Pilcrow, Search, Share2, Table, Video, type LucideIcon } from 'lucide-react';
import { useState } from 'react';
import { BLOCKS, getBlock } from '@ologic/blocks';
import { GRID_TEMPLATES, readingOrder } from '@ologic/shared';
import { insertBlock, newSection } from './ops';
import { edit, select, useEditor, type Drag } from './store';

const ICONS: Record<string, LucideIcon> = { ClipboardList, Database, GalleryHorizontal, Heading, Image, LayoutGrid, ListCollapse, ListTree, Menu, Minus, Newspaper, PanelBottom, PanelTop, Pilcrow, Search, Share2, Table, Video };

const draggable = (drag: Drag, name: string) => ({
  draggable: true,
  onDragStart: (e: React.DragEvent) => {
    e.dataTransfer.setData('text/plain', name);
    e.dataTransfer.effectAllowed = 'copyMove';
    setTimeout(() => useEditor.setState({ drag }));
  },
  onDragEnd: () => useEditor.setState({ drag: null, drop: null }),
});

function addBlock(type: string) {
  const { target, selection, content, device } = useEditor.getState();
  const inSection = target?.sectionId ?? (selection?.kind === 'section' ? selection.id : content.layout.sections.find((s) => s.blocks.some((b) => b.id === selection?.id))?.id) ?? null;
  let id = '';
  edit((c) => void (id = insertBlock(c, inSection, type, device, target?.placement)));
  select({ kind: 'block', id });
}

export function Palette() {
  const [tab, setTab] = useState<'blocs' | 'grilles' | 'structure'>('blocs');
  const { content, selection } = useEditor();
  return (
    <aside className="panel palette" aria-label="Palette">
      <div className="tabs" role="tablist">
        {(['blocs', 'grilles', 'structure'] as const).map((t) => <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => setTab(t)}>{{ blocs: 'Blocs', grilles: 'Grilles', structure: 'Structure' }[t]}</button>)}
      </div>
      <div className="panel-body">
        {tab === 'blocs' && (
          <div className="palette-list">
            {BLOCKS.map((b) => {
              const Icon = ICONS[b.icon] ?? Box;
              return <button key={b.type} type="button" className="palette-item" title={b.description} data-type={b.type} onClick={() => addBlock(b.type)} {...draggable({ kind: 'new', type: b.type, span: b.defaultSpan }, b.label)}><Icon size={18} />{b.label}</button>;
            })}
            <p className="hint">Glissez un bloc dans la page, ou cliquez pour l'ajouter à la section choisie.</p>
          </div>
        )}
        {tab === 'grilles' && (
          <div className="grid-list">
            {GRID_TEMPLATES.map((g) => (
              <button key={g.id} type="button" className="grid-item" data-grid={g.id} {...draggable({ kind: 'grid', id: g.id }, g.name)}
                onClick={() => {
                  const section = newSection(g);
                  edit((c) => {
                    const i = c.layout.sections.findIndex((s) => s.id === selection?.id || s.blocks.some((b) => b.id === selection?.id));
                    c.layout.sections.splice(i < 0 ? c.layout.sections.length : i + 1, 0, section);
                  });
                  select({ kind: 'section', id: section.id });
                }}>
                <span className="grid-thumb">{g.zones.map((z, i) => <i key={i} style={{ gridColumn: `${z.col}/span ${z.span}`, gridRow: `${z.row}/span ${z.rowSpan}` }} />)}</span>
                {g.name}
              </button>
            ))}
            <p className="hint">Une grille ajoute une section. Ses emplacements guident la mise en page sans la limiter.</p>
          </div>
        )}
        {tab === 'structure' && (
          <ol className="tree">
            {content.layout.sections.map((s) => (
              <li key={s.id}>
                <button type="button" aria-current={selection?.id === s.id || undefined} onClick={() => select({ kind: 'section', id: s.id })}>{s.name || 'Section'}</button>
                <ol>{readingOrder(s.blocks).map((b) => <li key={b.id}><button type="button" aria-current={selection?.id === b.id || undefined} onClick={() => select({ kind: 'block', id: b.id })}>{getBlock(b.type)?.label ?? b.type}{typeof b.props.text === 'string' && b.props.text && <small> {b.props.text}</small>}</button></li>)}</ol>
              </li>
            ))}
          </ol>
        )}
      </div>
    </aside>
  );
}
