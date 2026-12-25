/** Styles communs à tous les thèmes. Ils ne dépendent que des variables du thème. */
export const BASE_CSS = `
*,*::before,*::after{box-sizing:border-box}
html{font-size:var(--base);-webkit-text-size-adjust:100%;scroll-behavior:smooth}
body{margin:0;background:var(--bg);color:var(--text);font-family:var(--font-body);line-height:var(--lh);overflow-wrap:break-word}
h1,h2,h3,h4{font-family:var(--font-heading);font-weight:var(--heading-weight);line-height:1.15;margin:0;text-wrap:balance}
h1{font-size:clamp(1.9rem,7vw,var(--h1))}h2{font-size:clamp(1.5rem,5vw,var(--h2))}h3{font-size:var(--h3)}h4{font-size:var(--h4)}
p{margin:0 0 1em}img{max-width:100%;height:auto;display:block}
a{color:var(--primary);text-underline-offset:.18em}
:focus-visible{outline:3px solid var(--accent);outline-offset:2px}
.ol-skip{position:absolute;left:-9999px}.ol-skip:focus{left:1rem;top:1rem;z-index:100;background:var(--bg);padding:.5rem 1rem}
.ol-section{padding:calc(var(--space)*2) 0;border:0 solid var(--border);position:relative}
.ol-site-header .ol-section,.ol-site-footer .ol-section{padding:var(--space) 0}
.ol-grid{display:grid;grid-template-columns:repeat(12,minmax(0,1fr));gap:var(--gap,calc(var(--space)*1.5));margin:0 auto;padding:0 max(var(--space),16px)}
.ol-grid-contained{max-width:calc(var(--container) + 2*max(var(--space),16px))}
.ol-b{min-width:0;border:0 solid var(--border)}
.ol-b>:last-child,.ol-text>:last-child{margin-bottom:0}
.ol-b h1 a,.ol-b h2 a,.ol-b h3 a,.ol-b h4 a{color:inherit;text-decoration:none}
.ol-b h1 a:hover,.ol-b h2 a:hover,.ol-b h3 a:hover,.ol-b h4 a:hover{text-decoration:underline}
.ol-subtitle{margin-top:.75em;font-size:1.15em;opacity:.8}
.ol-text h2,.ol-text h3,.ol-text h4{margin:1.4em 0 .5em}.ol-text>:first-child{margin-top:0}
.ol-text blockquote{margin:1.2em 0;padding-inline-start:1.2em;border-inline-start:3px solid var(--accent)}
.ol-text pre{overflow:auto;padding:1em;background:var(--surface);border-radius:var(--radius)}
.ol-text+.ol-button{margin-top:1em}
.ol-button{display:inline-block;padding:.7em 1.4em;border:2px solid var(--primary);border-radius:var(--radius);font:inherit;font-weight:600;line-height:1.2;text-decoration:none;cursor:pointer}
.ol-button-solid{background:var(--primary);color:var(--on-primary)}.ol-button-outline{background:transparent;color:var(--primary)}
.ol-button:hover{filter:brightness(.92)}
.ol-menu{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:.5rem 2rem}
.ol-brand{font-family:var(--font-heading);font-weight:var(--heading-weight);font-size:1.25rem;color:inherit;text-decoration:none}
.ol-menu ul,.ol-footer nav ul{list-style:none;margin:0;padding:0;display:flex;flex-wrap:wrap;gap:.25rem 1.5rem}
.ol-menu li{position:relative}.ol-menu nav a,.ol-menu nav span{display:block;padding:.4rem 0;color:inherit;text-decoration:none}
.ol-menu nav a:hover,.ol-menu nav a[aria-current]{text-decoration:underline;text-decoration-thickness:2px;text-underline-offset:.4em}
.ol-menu-horizontal li ul{display:none;position:absolute;z-index:20;top:100%;left:-1rem;min-width:12rem;padding:.5rem 1rem;background:var(--bg);color:var(--text);border:1px solid var(--border);border-radius:var(--radius);flex-direction:column}
.ol-menu-horizontal li:hover>ul,.ol-menu-horizontal li:focus-within>ul{display:flex}
.ol-menu-vertical ul{flex-direction:column}.ol-menu-vertical li ul{padding-inline-start:1rem}
.ol-menu-toggle{display:none;font:inherit;padding:.4rem .9rem;background:transparent;color:inherit;border:1px solid currentColor;border-radius:var(--radius);cursor:pointer}
.ol-cards{display:grid;grid-template-columns:repeat(var(--cols,3),minmax(0,1fr));gap:calc(var(--space)*1.5)}
.ol-list{display:grid;gap:calc(var(--space)*1.5)}
.ol-card{background:var(--surface);color:var(--text);border-radius:var(--radius);overflow:hidden}
.ol-card>img{width:100%;aspect-ratio:16/10;object-fit:cover}
.ol-card-body{padding:calc(var(--space)*1.25)}.ol-card-body>*{margin:0 0 .5em}.ol-card-body>:last-child{margin-bottom:0}
.ol-card time,.ol-meta{font-size:.875em;color:var(--muted)}
.ol-list .ol-card{display:grid;grid-template-columns:minmax(0,1fr)}.ol-list .ol-card:has(>img){grid-template-columns:minmax(120px,1fr) 3fr}
.ol-list .ol-card>img{height:100%}
.ol-titles{margin:0;padding-inline-start:1.2em}.ol-pagination{display:flex;justify-content:center;gap:1.5rem;margin-top:calc(var(--space)*2)}
.ol-figure{margin:0}.ol-figure img{width:100%;border-radius:var(--radius)}.ol-figure figcaption{margin-top:.5em;font-size:.875em;color:var(--muted)}
.ol-separator{display:flex;align-items:center}.ol-separator hr{width:100%;border:0;margin:0}
.ol-index-title{font-weight:700;margin-bottom:.5em}.ol-index ul{list-style:none;padding:0;margin:0}.ol-index ol{margin:0;padding-inline-start:1.4em}.ol-index li{margin:.3em 0}
.ol-footer-main{display:flex;flex-wrap:wrap;justify-content:space-between;gap:calc(var(--space)*1.5)}.ol-footer a{color:inherit}
.ol-copyright{margin:calc(var(--space)*1.5) 0 0;font-size:.875em;opacity:.8}
.ol-form{display:flex;flex-wrap:wrap;gap:var(--space)}.ol-field{flex:1 1 100%;min-width:0;border:0;margin:0;padding:0}.ol-field-half{flex:1 1 calc(50% - var(--space))}
.ol-field>label:not(.ol-check),.ol-field legend{display:block;font-weight:600;margin-bottom:.35em;padding:0}
.ol-field input:not([type=checkbox],[type=radio]),.ol-field textarea,.ol-field select{width:100%;padding:.65em .8em;font:inherit;color:var(--text);background:var(--bg);border:1px solid color-mix(in srgb,var(--text) 50%,var(--bg));border-radius:var(--radius)}
.ol-check{display:flex;gap:.5em;align-items:baseline;margin:.25em 0}.ol-field small{display:block;margin-top:.3em;opacity:.8}.ol-required{color:var(--accent)}
.ol-hp{position:absolute;left:-9999px}.ol-form-status{flex:1 1 100%;margin:0;font-weight:600}.ol-form-status:empty{display:none}
.ol-form-status[data-state=error]{border-inline-start:4px solid #c62828;padding-inline-start:.75em}.ol-form-status[data-state=ok]{border-inline-start:4px solid var(--accent);padding-inline-start:.75em}
.ol-table-wrap{overflow-x:auto}table{border-collapse:collapse;width:100%}th,td{text-align:start;padding:.6em .8em;border-bottom:1px solid var(--border);vertical-align:top}
.ol-post{max-width:46rem;margin:0 auto;padding:calc(var(--space)*3) max(var(--space),16px)}.ol-post header{margin-bottom:calc(var(--space)*2)}.ol-post header p{color:var(--muted);margin:.75em 0 0}.ol-post .ol-cover{width:100%;border-radius:var(--radius);margin-bottom:calc(var(--space)*2)}
@media (max-width:1023px){.ol-cards{grid-template-columns:repeat(min(var(--cols,3),2),minmax(0,1fr))}}
@media (max-width:639px){
.ol-cards:not(.ol-gallery){grid-template-columns:minmax(0,1fr)}
.js .ol-menu-collapse .ol-menu-toggle{display:block}.js .ol-menu-collapse nav{display:none;flex-basis:100%}.js .ol-menu-collapse nav.is-open{display:block}
.ol-menu-collapse nav ul{flex-direction:column}.ol-menu-horizontal li ul{display:flex;position:static;border:0;padding:0 0 0 1rem;background:none;color:inherit}
}
@media (prefers-reduced-motion:reduce){html{scroll-behavior:auto}*{transition:none!important;animation:none!important}}
`;
