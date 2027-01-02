import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { LayoutView, pageCss, type EditorHooks, type RenderContext } from '@ologic/blocks';
import { SIDEBAR_WIDTH, sideOf, type Content, type Device, type Page, type Side, type Theme } from '@ologic/shared';
import { CANVAS_CSS } from './canvasCss';
import { tr } from '../i18n';
import { usePhone } from './phone';

export const DEVICE_WIDTH: Record<Device, number> = { desktop: 1280, tablet: 820, mobile: 390 };
const DOC = '<!doctype html><html class="js"><head></head><body></body></html>';

interface Props {
  content: Content;
  kind?: Page['kind'];
  ctx: RenderContext;
  theme: Pick<Theme, 'tokens' | 'css'> | null;
  header: Content | null;
  footer: Content | null;
  left: Content | null;
  right: Content | null;
  device: Device;
  editor?: EditorHooks;
  dragging?: boolean;
  onKeyDown?: (e: React.KeyboardEvent) => void;
  onBackground?: () => void;
  children?: ReactNode;
}

/** Affiche le site dans une iframe à la vraie largeur de l'écran choisi, réduite au besoin pour tenir dans la fenêtre. */
export function SiteFrame({ content, kind = 'page', ctx, theme, header, footer, left, right, device, editor, dragging, onKeyDown, onBackground, children }: Props) {
  const wrap = useRef<HTMLDivElement>(null);
  const [body, setBody] = useState<HTMLElement | null>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = wrap.current!;
    const observer = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight }));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const phone = usePhone();
  // Sur un téléphone, on voit la mise en page mobile; les réglages « ordinateur » restent ceux qu'on modifie, donc valables partout.
  const width = DEVICE_WIDTH[phone && device === 'desktop' ? 'mobile' : device];
  const scale = Math.min(1, box.w / width || 1);
  const view = <LayoutView layout={content.layout} ctx={ctx} editor={editor} />;
  const frozen = (c: Content) => <LayoutView layout={c.layout} ctx={ctx} />;
  const side = sideOf(kind);
  // Les barres que la page n'affiche pas.
  const bars = { left: content.hideSidebars?.includes('left') ? null : left, right: content.hideSidebars?.includes('right') ? null : right };
  const around = kind === 'page' ? [header, bars.left, bars.right, footer].filter((c) => c !== null) : [];
  const css = pageCss(theme, [...around, content], Boolean(editor));
  const aside = (s: Side, c: Content, inside: ReactNode, className = '') => (
    <aside className={`ol-sidebar ol-sidebar-${s}${className}`} style={{ '--ol-sidebar-width': `${c.sidebar?.width ?? SIDEBAR_WIDTH.initial}px` } as React.CSSProperties}>
      <div className="ol-sidebar-body">{inside}</div>
    </aside>
  );
  const main = <main>{view}</main>;

  return (
    <div className="frame-wrap" ref={wrap}>
      <div className="frame-size" style={{ width: width * scale }}>
        <iframe title={tr('Aperçu du site')} srcDoc={DOC} onLoad={(e) => setBody(e.currentTarget.contentDocument!.body)} style={{ width, height: box.h / scale, transform: `scale(${scale})` }} />
      </div>
      {body && createPortal(
        <div
          className="ed-body" data-dragging={dragging || undefined} data-zone={kind !== 'page' || undefined} data-phone={phone || undefined} onKeyDown={onKeyDown}
          onClickCapture={(e) => { if ((e.target as HTMLElement).closest('a')) e.preventDefault(); }}
          onClick={onBackground} onSubmit={(e) => e.preventDefault()}
          // Les commandes de l'éditeur gardent leur taille à l'écran quand l'aperçu est réduit.
          style={{ '--ed-zoom': 1 / scale } as React.CSSProperties}
        >
          <style>{css}</style>
          <style>{CANVAS_CSS}</style>
          {kind === 'page' && header && <header className="ol-site-header ed-frozen">{frozen(header)}</header>}
          {kind === 'header' ? <header className="ol-site-header">{view}</header>
            : kind === 'footer' ? <footer className="ol-site-footer">{view}</footer>
              : side ? aside(side, content, view)
                : bars.left || bars.right ? (
                  <div className="ol-layout">
                    {bars.left && aside('left', bars.left, frozen(bars.left), ' ed-frozen')}
                    {main}
                    {bars.right && aside('right', bars.right, frozen(bars.right), ' ed-frozen')}
                  </div>
                ) : main}
          {children}
          {kind === 'page' && footer && <footer className="ol-site-footer ed-frozen">{frozen(footer)}</footer>}
        </div>,
        body,
      )}
    </div>
  );
}
