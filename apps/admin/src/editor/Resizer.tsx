import { useState, type KeyboardEvent, type PointerEvent } from 'react';
import { tr } from '../i18n';
import { local } from '../storage';

export const PANELS = {
  sidebar: { label: tr('Largeur du menu'), initial: 232, min: 200, max: 420 },
  palette: { label: tr('Largeur de la palette'), initial: 220, min: 180, max: 420 },
  inspector: { label: tr('Largeur des propriétés'), initial: 330, min: 260, max: 600 },
} as const;
export type Panel = keyof typeof PANELS;

const clamp = (panel: Panel, w: number) => Math.min(PANELS[panel].max, Math.max(PANELS[panel].min, Math.round(w)));
const storageKey = (panel: Panel) => `ologic-largeur-${panel}`;

/** Largeur mémorisée dans le navigateur; sans enregistrement, la largeur par défaut de la feuille de style s'applique. */
export function usePanelWidth(panel: Panel) {
  const [width, setWidth] = useState<number | null>(() => {
    const saved = Number(local.get(storageKey(panel)));
    return saved ? clamp(panel, saved) : null;
  });
  const change = (value: number | null) => {
    const next = value === null ? null : clamp(panel, value);
    if (next === null) local.remove(storageKey(panel));
    else local.set(storageKey(panel), String(next));
    setWidth(next);
  };
  return [width, change] as const;
}

export function Resizer({ panel, width, onChange }: { panel: Panel; width: number | null; onChange: (w: number | null) => void }) {
  const { label, initial, min, max } = PANELS[panel];
  // Le menu et la palette sont à gauche de leur poignée, les propriétés à droite de la leur.
  const before = panel !== 'inspector';
  const direction = before ? 1 : -1;
  const current = (handle: HTMLElement) => (before ? handle.previousElementSibling : handle.nextElementSibling)!.getBoundingClientRect().width;

  const drag = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const handle = e.currentTarget;
    const start = { x: e.clientX, w: current(handle) };
    // La capture garde le pointeur, même au-dessus de l'iframe du canevas.
    handle.setPointerCapture(e.pointerId);
    const move = (ev: globalThis.PointerEvent) => onChange(start.w + direction * (ev.clientX - start.x));
    handle.addEventListener('pointermove', move);
    handle.addEventListener('lostpointercapture', () => handle.removeEventListener('pointermove', move), { once: true });
  };
  const key = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.key === 'ArrowRight' ? direction : e.key === 'ArrowLeft' ? -direction : 0;
    if (!step) return;
    e.preventDefault();
    // La touche ne doit pas aussi déplacer le bloc sélectionné.
    e.stopPropagation();
    onChange(current(e.currentTarget) + step * (e.shiftKey ? 40 : 10));
  };

  return (
    <div
      className={`resizer resizer-${panel}`} role="separator" aria-orientation="vertical" aria-label={label} tabIndex={0}
      aria-valuenow={width ?? initial} aria-valuemin={min} aria-valuemax={max}
      title={tr('{label} (double-clic : largeur par défaut)', { label })}
      onPointerDown={drag} onKeyDown={key} onDoubleClick={() => onChange(null)}
    />
  );
}
