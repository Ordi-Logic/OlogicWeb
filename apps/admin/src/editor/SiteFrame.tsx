import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { LayoutView, pageCss, type EditorHooks, type RenderContext } from '@ologic/blocks';
import type { Content, Device, Page, Theme } from '@ologic/shared';
import { CANVAS_CSS } from './canvasCss';
import { tr } from '../i18n';

export const DEVICE_WIDTH: Record<Device, number> = { desktop: 1280, tablet: 820, mobile: 390 };
const DOC = '<!doctype html><html class="js"><head></head><body></body></html>';

interface Props {
  content: Content;
  kind?: Page['kind'];
  ctx: RenderContext;
  theme: Pick<Theme, 'tokens' | 'css'> | null;
  header: Content | null;
  footer: Content | null;
  device: Device;
  editor?: EditorHooks;
  dragging?: boolean;
  onKeyDown?: (e: React.KeyboardEvent) => void;
  onBackground?: () => void;
  children?: ReactNode;
}

/** Affiche le site dans une iframe à la vraie largeur de l'écran choisi, réduite au besoin pour tenir dans la fenêtre. */
export function SiteFrame({ content, kind = 'page', ctx, theme, header, footer, device, editor, dragging, onKeyDown, onBackground, children }: Props) {
  const wrap = useRef<HTMLDivElement>(null);
  const [body, setBody] = useState<HTMLElement | null>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = wrap.current!;
    const observer = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight }));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const width = DEVICE_WIDTH[device];
  const scale = Math.min(1, box.w / width || 1);
  const view = <LayoutView layout={content.layout} ctx={ctx} editor={editor} />;
  const frozen = (c: Content) => <LayoutView layout={c.layout} ctx={ctx} />;
  const css = pageCss(theme, [...(kind === 'page' ? [header, footer].filter((c) => c !== null) : []), content], Boolean(editor));

  return (
    <div className="frame-wrap" ref={wrap}>
      <div className="frame-size" style={{ width: width * scale }}>
        <iframe title={tr('Aperçu du site')} srcDoc={DOC} onLoad={(e) => setBody(e.currentTarget.contentDocument!.body)} style={{ width, height: box.h / scale, transform: `scale(${scale})` }} />
      </div>
      {body && createPortal(
        <div
          className="ed-body" data-dragging={dragging || undefined} data-zone={kind !== 'page' || undefined} onKeyDown={onKeyDown}
          onClickCapture={(e) => { if ((e.target as HTMLElement).closest('a')) e.preventDefault(); }}
          onClick={onBackground} onSubmit={(e) => e.preventDefault()}
        >
          <style>{css}</style>
          <style>{CANVAS_CSS}</style>
          {kind === 'page' && header && <header className="ol-site-header ed-frozen">{frozen(header)}</header>}
          {kind === 'header' ? <header className="ol-site-header">{view}</header> : kind === 'footer' ? <footer className="ol-site-footer">{view}</footer> : <main>{view}</main>}
          {children}
          {kind === 'page' && footer && <footer className="ol-site-footer ed-frozen">{frozen(footer)}</footer>}
        </div>,
        body,
      )}
    </div>
  );
}
