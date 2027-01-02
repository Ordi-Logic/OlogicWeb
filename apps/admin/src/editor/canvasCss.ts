import { tr } from '../i18n';
/** Repères visibles dans le canevas seulement : cyan pour la grille, magenta pour les marges. */
export const CANVAS_CSS = `
html{scroll-behavior:auto}
.ed-frozen{opacity:.55;pointer-events:none}
.ed-body[data-zone] main,.ed-body[data-zone]{min-height:0}
.ed-body[data-zone]{padding-top:40px}
.ed-body[data-zone]>.ol-sidebar{width:var(--ol-sidebar-width);max-width:none;margin:0 auto;min-height:320px;border-width:1px}
.ol-sidebar .ed-size-e,.ol-sidebar .ed-size-w{display:none}
[data-section]{min-height:64px;outline:1px dashed transparent;outline-offset:-1px}
[data-section]:hover{outline-color:#0090bd66}
[data-section][data-selected]{outline:2px solid #0090bd;outline-offset:-2px}
[data-section]>.ol-grid{min-height:48px}
.ol-grid-tab{min-height:64px}
[data-block]{position:relative;cursor:grab;min-height:12px}
[data-block]:hover{outline:1px solid #0090bd}
[data-block][data-selected]{outline:2px solid #0090bd;outline-offset:1px;z-index:5}
[data-block][data-dragging]{opacity:.35}
[data-section][data-restricted]{position:relative}
[data-restricted]::before{content:'🔒 ${tr('Réservé')}';position:absolute;top:0;right:0;z-index:20;padding:2px 6px;border-radius:0 0 0 4px;background:#0b2a38;color:#fff;font:500 11px/1.4 system-ui,sans-serif;pointer-events:none}
[data-section][data-hidden]{position:relative}
[data-section][data-hidden]>.ol-grid,[data-block][data-hidden]>:not(.ed-bar,.ed-h,.ed-tip){opacity:.35}
[data-hidden]::after{content:'${tr('Masqué')}';position:absolute;top:0;left:0;z-index:20;padding:2px 6px;border-radius:0 0 4px 0;background:#0b2a38;color:#fff;font:500 11px/1.4 system-ui,sans-serif;pointer-events:none}
[data-block] a,[data-block] button,[data-block] input,[data-block] select,[data-block] textarea{pointer-events:none}
[data-block] button[data-tab]{pointer-events:auto}
.ed-body[data-dragging] .ol-grid{background-image:repeating-linear-gradient(to right,#0090bd14 0 calc((100% - 11*var(--gap,24px))/12),transparent 0 calc((100% - 11*var(--gap,24px))/12 + var(--gap,24px)));background-origin:content-box;background-clip:content-box}
.ol-placeholder,.ed-zone{display:flex;align-items:center;justify-content:center;min-height:64px;padding:12px;border:1px dashed #6a7a88;border-radius:4px;color:#4a5966;background:#ffffffb3;font:500 14px/1.4 system-ui,sans-serif;text-align:center}
.ed-zone{width:100%;cursor:pointer}.ed-zone[data-target]{border:2px solid #0090bd;color:#00607e}
.ed-ghost{min-height:48px;background:#0090bd33;border:2px solid #0090bd;border-radius:4px;pointer-events:none;z-index:9}
.ed-line{position:absolute;left:0;right:0;height:4px;background:#0090bd;z-index:20;pointer-events:none}.ed-line-top{top:-2px}.ed-line-bottom{bottom:-2px}
.ed-bar{position:absolute;z-index:30;display:flex;align-items:center;height:28px;background:#0b2a38;color:#fff;border-radius:4px;font:500 12px/1 system-ui,sans-serif;white-space:nowrap;cursor:default}
.ed-bar-block{bottom:calc(100% + 5px);left:-2px}.ed-bar-section{top:4px;right:8px}
.ed-bar span{padding:0 8px}.ed-bar button.ed-act{pointer-events:auto;display:grid;place-items:center;width:28px;height:28px;padding:0;border:0;background:none;color:inherit;cursor:pointer}.ed-bar button.ed-act:hover{background:#ffffff2e}
.ed-h{position:absolute;z-index:29;touch-action:none}
.ed-size{width:12px;height:12px;background:#fff;border:2px solid #0090bd;border-radius:50%}
.ed-size-e{right:-8px;top:calc(50% - 6px);cursor:ew-resize}.ed-size-w{left:-8px;top:calc(50% - 6px);cursor:ew-resize}.ed-size-s{bottom:-8px;left:calc(50% - 6px);cursor:ns-resize}
.ed-margin{background:#d1147a;border-radius:3px}
.ed-margin-top,.ed-margin-bottom{width:26px;height:6px;left:calc(25% - 13px);cursor:ns-resize}.ed-margin-top{top:-4px}.ed-margin-bottom{bottom:-4px}
.ed-margin-left,.ed-margin-right{height:20px;width:6px;top:calc(25% - 10px);cursor:ew-resize}.ed-margin-left{left:-4px}.ed-margin-right{right:-4px}
.ed-body[data-phone] :is(.ed-size,.ed-margin,button.ed-zone){display:none}
.ed-tip{position:absolute;z-index:31;left:50%;top:50%;transform:translate(-50%,-50%);padding:5px 9px;border-radius:4px;background:#0b2a38;color:#fff;font:600 12px/1 system-ui,sans-serif;pointer-events:none;white-space:nowrap}
.ed-add{position:absolute;left:50%;bottom:0;transform:translate(-50%,50%) scale(var(--ed-zoom,1));z-index:28;display:flex;gap:2px;padding:2px;border-radius:999px;background:#0b2a38;white-space:nowrap;opacity:0;pointer-events:none}
.ed-add button{padding:5px 12px;border:0;border-radius:999px;background:none;color:#fff;font:600 12px/1.2 system-ui,sans-serif;cursor:pointer}.ed-add button:hover,.ed-add button:focus-visible{background:#ffffff2e}
[data-section]:hover>.ed-add,[data-section][data-selected]>.ed-add,[data-section]:last-of-type>.ed-add,.ed-add:focus-within,.ed-add[data-open]{opacity:1;pointer-events:auto}
.ed-empty{padding:80px 24px;text-align:center;font:500 16px/1.5 system-ui,sans-serif;color:#4a5966}
`;
