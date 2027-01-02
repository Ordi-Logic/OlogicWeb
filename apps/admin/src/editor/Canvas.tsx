import { ArrowDown, ArrowUp, ClipboardCopy, Copy, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { expandLayout, type EditorHooks, type RenderContext } from '@ologic/blocks';
import { getBlock } from '../catalog';
import { childrenOf, effectivePlacements, freeZones, overlaps, sameParent, TABS_TYPE, type Parent, type Block, type Box, type Content, type Device, type Placement, type Section, type Theme } from '@ologic/shared';
import { GRID_TEMPLATES } from '../catalog';
import { useClipboard } from './clipboard';
import { clampPlacement, duplicateBlock, duplicateSection, findBlock, insertBlock, moveBlock, moveSection, newSection, nudge, placeBlock, removeBlock } from './ops';
import { SiteFrame } from './SiteFrame';
import { copySelection, edit, openTab, paste, redo, select, startGesture, undo, useEditor, type Drag, type Drop } from './store';
import { tr } from '../i18n';
import { usePhone } from './phone';

/** Convertit un point de l'écran en cellule de la grille, d'après les pistes réellement calculées. */
export function cellAt(grid: HTMLElement, x: number, y: number): { col: number; row: number } {
  const css = grid.ownerDocument.defaultView!.getComputedStyle(grid);
  const rect = grid.getBoundingClientRect();
  const index = (pos: number, tracks: string, gap: number) => {
    let i = 1;
    for (const size of tracks === 'none' ? [] : tracks.split(' ').map(parseFloat)) {
      if (pos < size + gap / 2) return i;
      pos -= size + gap;
      i++;
    }
    return i;
  };
  return {
    col: Math.min(12, index(x - rect.left - parseFloat(css.paddingLeft), css.gridTemplateColumns, parseFloat(css.columnGap) || 0)),
    row: index(y - rect.top - parseFloat(css.paddingTop), css.gridTemplateRows, parseFloat(css.rowGap) || 0),
  };
}

function dropAt(section: Section, device: Device, drag: Exclude<Drag, { kind: 'grid' }>, cell: { col: number; row: number }, parent?: Parent): Placement {
  const others = effectivePlacements(childrenOf(section.blocks, parent), device);
  if (drag.kind === 'move') others.delete(drag.id);
  const point = { ...cell, span: 1, rowSpan: 1 };
  const zone = !parent && device === 'desktop' && freeZones(section, others).find((z) => overlaps(z, point));
  if (zone) return { ...zone };
  const col = drag.kind === 'move' ? cell.col - drag.grabCol : cell.col - Math.floor(drag.span / 2);
  return clampPlacement({ col, row: cell.row, span: drag.span, rowSpan: drag.kind === 'move' ? drag.rowSpan : 1 });
}

export function finishDrop(sectionId: string | null, drop: Drop) {
  const { drag, device } = useEditor.getState();
  useEditor.setState({ drag: null, drop: null });
  if (!drag || !drop) return;
  if (drag.kind === 'grid') {
    if (!('sectionIndex' in drop)) return;
    const section = newSection(GRID_TEMPLATES.find((g) => g.id === drag.id));
    edit((c) => void c.layout.sections.splice(drop.sectionIndex, 0, section));
    return select({ kind: 'section', id: section.id });
  }
  if (!sectionId || !('placement' in drop)) return;
  if (drag.kind === 'move') return edit((c) => moveBlock(c, drag.id, sectionId, device, drop.placement, drop.parent));
  if (drag.templateId) return void useEditor.setState({ pending: { templateId: drag.templateId, sectionId, placement: drop.placement, parent: drop.parent } });
  let id = '';
  edit((c) => void (id = insertBlock(c, sectionId, drag.type, device, drop.placement, drop.parent)));
  select({ kind: 'block', id });
}

type Side = keyof Box;

function BlockTools({ block, section, device }: { block: Block; section: Section; device: Device }) {
  const [tip, setTip] = useState('');
  const act = (fn: () => void) => ({ className: 'ed-act', type: 'button' as const, onClick: (e: React.MouseEvent) => { e.stopPropagation(); fn(); } });

  /** Suit le pointeur jusqu'au relâchement; `onMove` reçoit le bloc, la grille et la position. */
  const track = (e: React.PointerEvent<HTMLElement>, onMove: (ev: PointerEvent, gesture: ReturnType<typeof startGesture>) => void) => {
    e.preventDefault();
    e.stopPropagation();
    const handle = e.currentTarget;
    const gesture = startGesture();
    handle.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => onMove(ev, gesture);
    const stop = () => {
      handle.removeEventListener('pointermove', move);
      gesture.end();
      setTip('');
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('lostpointercapture', stop, { once: true });
  };

  const resizeWidth = (side: 'e' | 'w') => (e: React.PointerEvent<HTMLElement>) => {
    const grid = e.currentTarget.closest<HTMLElement>('.ol-grid')!;
    const start = effectivePlacements(childrenOf(section.blocks, block.parent), device).get(block.id)!;
    track(e, (ev, g) => {
      const { col } = cellAt(grid, ev.clientX, ev.clientY);
      const end = start.col + start.span - 1;
      const next = side === 'e' ? { ...start, span: Math.max(1, col - start.col + 1) } : { ...start, col: Math.min(col, end), span: end - Math.min(col, end) + 1 };
      setTip(tr('{span} / 12 colonnes', { span: next.span }));
      g.move((c) => placeBlock(c.layout.sections.find((s) => s.id === section.id)!, block.id, device, next));
    });
  };
  const setStyle = (c: Content, fn: (s: NonNullable<Block['style'][Device]>) => void) => {
    const b = findBlock(c, block.id)!.block;
    fn((b.style[device] ??= {}));
  };
  const resizeHeight = (e: React.PointerEvent<HTMLElement>) => {
    const h = e.currentTarget.closest<HTMLElement>('[data-block]')!.getBoundingClientRect().height;
    const y = e.clientY;
    track(e, (ev, g) => {
      const v = Math.max(0, Math.round((h + ev.clientY - y) / 8) * 8);
      setTip(tr('Hauteur min. {v}px', { v }));
      g.move((c) => setStyle(c, (s) => (s.minHeight = `${v}px`)));
    });
  };
  const resizeMargin = (side: Side) => (e: React.PointerEvent<HTMLElement>) => {
    const el = e.currentTarget.closest<HTMLElement>('[data-block]')!;
    const from = parseFloat(el.ownerDocument.defaultView!.getComputedStyle(el).getPropertyValue(`margin-${side}`)) || 0;
    const { clientX, clientY } = e;
    // Tirer vers le bloc agrandit la marge du haut et de gauche; s'en éloigner agrandit celle du bas et de droite.
    track(e, (ev, g) => {
      const delta = side === 'top' || side === 'bottom' ? ev.clientY - clientY : side === 'left' ? ev.clientX - clientX : clientX - ev.clientX;
      const v = Math.max(0, Math.round((from + delta) / 4) * 4);
      setTip(tr('Marge {v}px', { v }));
      g.move((c) => setStyle(c, (s) => (s.margin = { ...s.margin, [side]: `${v}px` })));
    });
  };

  return (
    <>
      <div className="ed-bar ed-bar-block">
        <span>{getBlock(block.type)?.label ?? block.type}</span>
        <button {...act(() => edit((c) => nudge(c, block.id, device, 'up')))} title={tr('Monter')} aria-label={tr('Monter')}><ArrowUp size={14} /></button>
        <button {...act(() => edit((c) => nudge(c, block.id, device, 'down')))} title={tr('Descendre')} aria-label={tr('Descendre')}><ArrowDown size={14} /></button>
        <button {...act(() => { let id: string | null = null; edit((c) => void (id = duplicateBlock(c, block.id))); if (id) select({ kind: 'block', id }); })} title={tr('Dupliquer')} aria-label={tr('Dupliquer')}><Copy size={14} /></button>
        <button {...act(() => void copySelection())} title={tr('Copier (Ctrl+C)')} aria-label={tr('Copier')}><ClipboardCopy size={14} /></button>
        <button {...act(() => { edit((c) => removeBlock(c, block.id)); select(null); })} title={tr('Supprimer')} aria-label={tr('Supprimer')}><Trash2 size={14} /></button>
      </div>
      <i className="ed-h ed-size ed-size-e" title={tr('Largeur')} onPointerDown={resizeWidth('e')} />
      <i className="ed-h ed-size ed-size-w" title={tr('Largeur')} onPointerDown={resizeWidth('w')} />
      <i className="ed-h ed-size ed-size-s" title={tr('Hauteur minimale')} onPointerDown={resizeHeight} />
      {(['top', 'right', 'bottom', 'left'] as const).map((s) => <i key={s} className={`ed-h ed-margin ed-margin-${s}`} title={tr('Marge')} onPointerDown={resizeMargin(s)} />)}
      {tip && <div className="ed-tip">{tip}</div>}
    </>
  );
}

function SectionTools({ section }: { section: Section }) {
  const act = (fn: () => void) => ({ className: 'ed-act', type: 'button' as const, onClick: (e: React.MouseEvent) => { e.stopPropagation(); fn(); } });
  return (
    <div className="ed-bar ed-bar-section">
      <span>{section.name || tr('Section')}</span>
      <button {...act(() => edit((c) => moveSection(c, section.id, -1)))} title={tr('Monter la section')} aria-label={tr('Monter la section')}><ArrowUp size={14} /></button>
      <button {...act(() => edit((c) => moveSection(c, section.id, 1)))} title={tr('Descendre la section')} aria-label={tr('Descendre la section')}><ArrowDown size={14} /></button>
      <button {...act(() => { let id: string | null = null; edit((c) => void (id = duplicateSection(c, section.id))); if (id) select({ kind: 'section', id }); })} title={tr('Dupliquer la section')} aria-label={tr('Dupliquer la section')}><Copy size={14} /></button>
      <button {...act(() => void copySelection())} title={tr('Copier la section (Ctrl+C)')} aria-label={tr('Copier la section')}><ClipboardCopy size={14} /></button>
      <button {...act(() => { edit((c) => void (c.layout.sections = c.layout.sections.filter((s) => s.id !== section.id))); select(null); })} title={tr('Supprimer la section')} aria-label={tr('Supprimer la section')}><Trash2 size={14} /></button>
    </div>
  );
}

const COMMON = ['title', 'paragraph', 'image', 'hero'];

/** Sous une section : ajoute une nouvelle section, avec un bloc courant ou vide pour la remplir depuis la palette. */
function AddHere({ section }: { section: Section }) {
  const [open, setOpen] = useState(false);
  const add = (type?: string) => {
    const next = newSection();
    let id = '';
    edit((c) => {
      c.layout.sections.splice(c.layout.sections.findIndex((s) => s.id === section.id) + 1, 0, next);
      if (type) id = insertBlock(c, next.id, type, useEditor.getState().device);
    });
    setOpen(false);
    select(type ? { kind: 'block', id } : { kind: 'section', id: next.id });
  };
  return (
    <div className="ed-add" data-open={open || undefined} onClick={(e) => e.stopPropagation()}>
      {open ? (
        <>
          {COMMON.map((type) => <button key={type} type="button" onClick={() => add(type)}>{getBlock(type)?.label}</button>)}
          <button type="button" onClick={() => add()}>{tr('Autre bloc…')}</button>
          <button type="button" aria-label={tr('Fermer')} onClick={() => setOpen(false)}>✕</button>
        </>
      ) : <button type="button" onClick={() => setOpen(true)}>{tr('+ Ajouter ici')}</button>}
    </div>
  );
}

export function handleKey(e: { key: string; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; altKey: boolean; preventDefault: () => void; target: EventTarget | null }) {
  const el = e.target as HTMLElement | null;
  if (el?.closest?.('input,textarea,select,[contenteditable=true],.cm-editor')) return;
  // Une fenêtre est ouverte : les touches ne doivent rien changer derrière elle.
  if (document.querySelector('dialog[open]')) return;
  const { selection, device } = useEditor.getState();
  const mod = e.ctrlKey || e.metaKey;
  const key = e.key.toLowerCase();
  const run = (fn: () => void) => { e.preventDefault(); fn(); };
  if (mod && key === 'z') return run(e.shiftKey ? redo : undo);
  if (mod && key === 'y') return run(redo);
  if (key === 'escape') return select(null);
  // Un texte surligné se copie comme d'habitude.
  if (mod && key === 'c' && selection && !el?.ownerDocument?.getSelection()?.toString()) return run(() => void copySelection());
  if (mod && key === 'v' && useClipboard.getState().clip) return run(paste);
  if (selection?.kind !== 'block') return;
  const { id } = selection;
  if (key === 'delete' || key === 'backspace') return run(() => { edit((c) => removeBlock(c, id)); select(null); });
  if (mod && key === 'd') return run(() => edit((c) => void duplicateBlock(c, id)));
  const dir = ({ arrowup: 'up', arrowdown: 'down', arrowleft: 'left', arrowright: 'right' } as const)[key];
  if (dir && e.altKey) run(() => edit((c) => nudge(c, id, device, dir)));
}

/** Le titre d'onglet visé dans le bloc `el`, et non dans un bloc qu'il contient. */
function openTargetTab(e: { target: EventTarget; currentTarget: Element }, blockId: string) {
  const tab = (e.target as HTMLElement).closest?.<HTMLElement>('[data-tab]');
  if (tab && tab.closest('[data-block]') === e.currentTarget) openTab(blockId, tab.dataset.tab!);
}

export function Canvas({ ctx, theme, header, footer, left, right, canEdit }: { ctx: RenderContext; theme: Theme | null; header: Content | null; footer: Content | null; left: Content | null; right: Content | null; canEdit: boolean }) {
  const { content, page, device, selection, drag, drop, target, openTabs } = useEditor();
  const phone = usePhone();

  // Les blocs modèles s'affichent dépliés; les modifications portent sur la mise en page brute.
  const shown = useMemo(() => {
    const expand = <C extends Content | null>(c: C): C => c && { ...c, layout: expandLayout(c.layout, ctx.blockTemplates, ctx.language) };
    return { content: expand(content), header: expand(header), footer: expand(footer), left: expand(left), right: expand(right) };
  }, [content, header, footer, left, right, ctx.blockTemplates, ctx.language]);

  const view = useMemo(() => ({ ...ctx, openTabs }), [ctx, openTabs]);

  const hooks = useMemo<EditorHooks>(() => {
    const selected = (id: string) => (selection?.id === id ? 'true' : undefined);
    return {
      sectionProps: (s) => ({
        'data-section': s.id,
        'data-restricted': s.visibility === 'members' ? 'true' : undefined,
        'data-hidden': s.hideOn?.includes(device) ? 'true' : undefined,
        'data-selected': selection?.kind === 'section' ? selected(s.id) : undefined,
        onClick: (e) => { e.stopPropagation(); select({ kind: 'section', id: s.id }); },
        onDragOver: (e) => {
          if (drag?.kind !== 'grid') return;
          e.preventDefault();
          const r = e.currentTarget.getBoundingClientRect();
          const i = content.layout.sections.findIndex((x) => x.id === s.id) + (e.clientY > r.top + r.height / 2 ? 1 : 0);
          if (!(drop && 'sectionIndex' in drop && drop.sectionIndex === i)) useEditor.setState({ drop: { sectionIndex: i } });
        },
        onDrop: (e) => { if (drag?.kind === 'grid') { e.preventDefault(); e.stopPropagation(); finishDrop(null, useEditor.getState().drop); } },
      }),
      sectionExtra: (s) => {
        const list = content.layout.sections;
        const i = list.findIndex((x) => x.id === s.id);
        const line = drop && 'sectionIndex' in drop ? drop.sectionIndex : -1;
        return (
          <>
            {canEdit && selection?.kind === 'section' && selection.id === s.id && <SectionTools section={s} />}
            {canEdit && !drag && <AddHere section={s} />}
            {line === i && <div className="ed-line ed-line-top" />}
            {line === list.length && i === list.length - 1 && <div className="ed-line ed-line-bottom" />}
          </>
        );
      },
      gridProps: (s, parent) => {
        // Un bloc Onglets ne va pas dans un onglet : la grille de la section, plus haut, reçoit alors le dépôt.
        const accepts = () => drag && drag.kind !== 'grid' && !(parent && (drag.kind === 'new' ? drag.type : content.layout.sections.flatMap((x) => x.blocks).find((b) => b.id === drag.id)?.type) === TABS_TYPE);
        return {
          onDragOver: (e) => {
            if (!drag || drag.kind === 'grid' || !accepts()) return;
            e.preventDefault();
            e.stopPropagation();
            const placement = dropAt(s, device, drag, cellAt(e.currentTarget, e.clientX, e.clientY), parent);
            const cur = drop && 'placement' in drop ? drop : null;
            if (cur?.sectionId !== s.id || !sameParent(cur.parent, parent) || JSON.stringify(cur.placement) !== JSON.stringify(placement)) useEditor.setState({ drop: { sectionId: s.id, parent, placement } });
          },
          onDrop: (e) => {
            if (!drag || drag.kind === 'grid' || !accepts()) return;
            e.preventDefault();
            e.stopPropagation();
            finishDrop(s.id, { sectionId: s.id, parent, placement: dropAt(s, device, drag, cellAt(e.currentTarget, e.clientX, e.clientY), parent) });
          },
        };
      },
      gridExtra: (s, parent) => {
        const ghost = drop && 'placement' in drop && drop.sectionId === s.id && sameParent(drop.parent, parent) ? drop.placement : null;
        const at = (p: Placement) => ({ gridColumn: `${p.col} / span ${p.span}`, gridRow: `${p.row} / span ${p.rowSpan}` });
        return (
          <>
            {!parent && canEdit && device === 'desktop' && freeZones(s, effectivePlacements(childrenOf(s.blocks), 'desktop')).map((z) => {
              const isTarget = target?.sectionId === s.id && JSON.stringify(target.placement) === JSON.stringify(z);
              return (
                <button type="button" key={`${z.col}-${z.row}`} className="ed-zone" style={at(z)} data-target={isTarget || undefined}
                  onClick={(e) => { e.stopPropagation(); useEditor.setState({ target: { sectionId: s.id, placement: z }, selection: { kind: 'section', id: s.id } }); }}>
                  {isTarget ? tr('Choisissez un bloc dans la palette') : tr('Glissez un bloc ici')}
                </button>
              );
            })}
            {parent && canEdit && !childrenOf(s.blocks, parent).length && <div className="ed-zone" style={{ gridColumn: '1 / -1' }}>{phone ? tr('Onglet vide : touchez « Ajouter » en bas') : tr('Onglet vide : glissez un bloc ici')}</div>}
            {!parent && canEdit && !s.blocks.length && !s.zones.length && <div className="ed-zone" style={{ gridColumn: '1 / -1' }}>{phone ? tr('Section vide : touchez « Ajouter » en bas') : tr('Section vide : glissez un bloc ici')}</div>}
            {ghost && <div className="ed-ghost" style={at(ghost)} />}
          </>
        );
      },
      blockProps: (b, s) => ({
        'data-block': b.id,
        'data-restricted': b.visibility === 'members' ? 'true' : undefined,
        'data-hidden': b.hideOn?.includes(device) ? 'true' : undefined,
        'data-selected': selected(b.id),
        'data-dragging': drag?.kind === 'move' && drag.id === b.id ? 'true' : undefined,
        tabIndex: 0,
        // Au doigt, le glissement sert à faire défiler la page.
        draggable: canEdit && !phone,
        onClick: (e) => { e.stopPropagation(); openTargetTab(e, b.id); if (selection?.id !== b.id) select({ kind: 'block', id: b.id }); },
        // Pendant un glissement, survoler un titre d'onglet l'ouvre.
        onDragOver: (e) => { if (drag) openTargetTab(e, b.id); },
        onKeyDown: (e) => { if (e.key === 'Enter' && e.target === e.currentTarget) select({ kind: 'block', id: b.id }); },
        onDragStart: (e) => {
          e.stopPropagation();
          e.dataTransfer.setData('text/plain', b.id);
          e.dataTransfer.effectAllowed = 'move';
          const p = effectivePlacements(childrenOf(s.blocks, b.parent), device).get(b.id)!;
          const cell = cellAt(e.currentTarget.parentElement!, e.clientX, e.clientY);
          const next: Drag = { kind: 'move', id: b.id, span: p.span, rowSpan: p.rowSpan, grabCol: Math.min(p.span - 1, Math.max(0, cell.col - p.col)) };
          // Chrome annule le glissement si le DOM change pendant dragstart.
          setTimeout(() => useEditor.setState({ drag: next, selection: { kind: 'block', id: b.id }, target: null }));
        },
        onDragEnd: () => useEditor.setState({ drag: null, drop: null }),
      }),
      blockExtra: (b, s) => canEdit && selection?.id === b.id && !drag && <BlockTools block={b} section={s} device={device} />,
    };
  }, [selection, content, drag, drop, target, device, canEdit, phone]);

  return (
    <SiteFrame content={shown.content} kind={page?.kind} ctx={view} theme={theme} header={shown.header} footer={shown.footer} left={shown.left} right={shown.right} device={device} editor={hooks} dragging={drag !== null && drag.kind !== 'grid'} onKeyDown={canEdit ? handleKey : undefined} onBackground={() => select(null)}>
      {!content.layout.sections.length && (
        <div className="ed-empty" onDragOver={(e) => { if (drag) e.preventDefault(); }} onDrop={(e) => {
          e.preventDefault();
          const d = useEditor.getState().drag;
          if (d?.kind === 'grid') return finishDrop(null, { sectionIndex: 0 });
          if (d?.kind === 'new' && d.templateId) useEditor.setState({ pending: { templateId: d.templateId, sectionId: null } });
          else if (d?.kind === 'new') edit((c) => void insertBlock(c, null, d.type, 'desktop'));
          useEditor.setState({ drag: null, drop: null });
        }}>{tr('La page est vide. Glissez une grille ou un bloc ici.')}</div>
      )}
    </SiteFrame>
  );
}
