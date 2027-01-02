/** Menu replié en bouton : liste empilée. `guard` limite les règles aux menus repliés à la même largeur. */
const stacked = (guard: string) => `
.js .ol-menu-collapse${guard} .ol-menu-toggle{display:block}.js .ol-menu-collapse${guard} nav{display:none;flex-basis:100%}.js .ol-menu-collapse${guard} nav.is-open{display:block}
.ol-menu-collapse${guard}{column-gap:1rem}
.ol-menu-collapse${guard} nav ul{flex-direction:column}
:is(.ol-menu-horizontal,.ol-menu-flyout)${guard} li ul,.ol-menu-horizontal${guard}>nav>ul>li.ol-panel>ul,.ol-menu-horizontal${guard}>nav>ul>li.ol-panel.is-closed>ul{display:flex;flex-direction:column;flex-wrap:nowrap;position:static;width:auto;max-width:none;min-width:0;gap:0;border:0;box-shadow:none;padding:0 0 0 1rem;background:none;color:inherit}
.ol-menu-horizontal${guard}>nav>ul>li.ol-panel>ul>li{flex:0 0 auto;margin:0;padding:.35rem 0;border:0}
.ol-menu-horizontal${guard}>nav>ul>li.ol-panel>ul>li.ol-panel-head{padding-inline:0}
.ol-menu-collapse${guard}>.ol-account{order:1;margin-inline-start:auto}.ol-menu-collapse${guard}>nav{order:2}
.ol-menu-collapse${guard}>.ol-cart-link{order:1;margin-inline-start:auto}.ol-menu-collapse${guard}>.ol-cart-link~.ol-account{margin-inline-start:0}
.ol-menu:not(.ol-menu-accordion)${guard} .ol-sub-toggle,.js .ol-menu:not(.ol-menu-accordion)${guard} .ol-sub-toggle{display:none}
/* Menu vertical replié : panier et compte restent dans la barre du haut; ouvert, ils passent sous les liens. */
.ol-menu-vertical.ol-menu-collapse${guard}>.ol-brand{flex:1}
.ol-menu-vertical.ol-menu-collapse${guard}>nav.is-open~:is(.ol-cart-link,.ol-account),html:not(.js) .ol-menu-vertical.ol-menu-collapse${guard}>:is(.ol-cart-link,.ol-account){order:3;margin-inline-start:0}
.js .ol-menu-vertical.ol-menu-collapse${guard}:not(.ol-sidebar *)>nav:not(.is-open)~.ol-account>div{top:calc(100% + .4rem);bottom:auto;left:auto;right:0}
.ol-sidebar .ol-menu-vertical.ol-menu-collapse${guard}>:is(.ol-cart-link,.ol-account){order:3;margin-inline-start:0}
.ol-links-divided${guard}>nav>ul>li{padding-inline:0}.ol-links-divided${guard}>nav>ul>li+li{border-inline-start:0;border-top:1px solid var(--border)}
/* Position choisie du bouton; elle ne vaut qu'aux largeurs où le menu est replié. */
.js .ol-menu-collapse${guard}.ol-toggle-right>.ol-menu-toggle{order:2;margin-inline-start:auto}
.js .ol-menu-collapse${guard}.ol-toggle-right:has(>.ol-cart-link,>.ol-account)>.ol-menu-toggle{margin-inline-start:0}
.js .ol-menu-vertical.ol-menu-collapse${guard}.ol-toggle-right:has(>nav.is-open)>.ol-menu-toggle{margin-inline-start:auto}
.js .ol-menu-collapse${guard}.ol-toggle-left{justify-content:flex-start}.js .ol-menu-collapse${guard}.ol-toggle-left>.ol-menu-toggle{order:-1}`;

/** Présentations des sous-menus sur grand écran; un menu replié en bouton ne les reçoit pas. */
const presentations = (guard: string) => `
.ol-drop-surface${guard}{--ol-drop:var(--surface)}.ol-drop-primary${guard}{--ol-drop:var(--primary)}
:is(.ol-menu-horizontal,.ol-menu-flyout)${guard}:is(.ol-drop-surface,.ol-drop-primary) li ul{background:var(--ol-drop)}
:is(.ol-menu-horizontal,.ol-menu-flyout)${guard}.ol-drop-primary>nav>ul>li>ul{--primary:var(--on-primary);--text:var(--on-primary);--muted:color-mix(in srgb,var(--on-primary) 82%,transparent);--border:color-mix(in srgb,var(--on-primary) 30%,transparent);--surface:color-mix(in srgb,var(--on-primary) 14%,transparent);--ol-menu-hover:var(--on-primary);color:var(--on-primary)}
:is(.ol-menu-horizontal,.ol-menu-flyout)${guard}.ol-frame-border li ul{box-shadow:none}
:is(.ol-menu-horizontal,.ol-menu-flyout)${guard}.ol-frame-shadow li ul{border-color:transparent}
:is(.ol-menu-horizontal,.ol-menu-flyout)${guard}.ol-frame-accent>nav>ul>li>ul{border-top:3px solid var(--accent)}
.ol-menu-horizontal${guard} li.ol-detail ul{min-width:19rem}
.ol-menu-horizontal${guard} li.ol-detail li>.ol-menu-desc{display:block;margin:-.25rem 0 .4rem;font-size:.875rem;line-height:1.4;color:var(--muted)}
/* Méga menu : le panneau prend la largeur de la barre; la zone ajoutée sous le lien évite qu'il se ferme en descendant. */
.ol-menu-horizontal${guard}>nav>ul>li.ol-mega{position:static}
.ol-menu-horizontal${guard}>nav>ul>li.ol-panel.ol-mega>ul{left:0;right:0;width:auto;max-width:none}
.ol-menu-horizontal${guard}>nav>ul>li.ol-panel.ol-mega>ul>li:not(.ol-panel-head){flex:1 1 12rem}
.ol-menu-horizontal${guard}>nav>ul>li.ol-mega>.ol-menu-item{position:relative}
.ol-menu-horizontal${guard}>nav>ul>li.ol-mega:is(:hover,.is-open)>.ol-menu-item::after{content:"";position:absolute;top:100%;left:0;right:0;height:1.5rem}
.ol-menu-horizontal${guard}>nav>ul>li.ol-panel.ol-tiles>ul{max-width:min(47rem,100vw - 2rem);gap:1.25rem 1rem;padding:1rem}
.ol-menu-horizontal${guard}>nav>ul>li.ol-panel.ol-tiles>ul>li:not(.ol-panel-head){flex:0 0 14rem;margin:0;padding:0;border:0}
.ol-menu-horizontal${guard}>nav>ul>li.ol-panel.ol-tiles>ul>li.ol-panel-head{margin:0;padding:0 0 .6rem}
.ol-menu-horizontal${guard}>nav>ul>li.ol-panel.ol-tiles>ul>li.has-children>.ol-menu-item>:first-child{color:var(--primary);font-size:1em;font-weight:700;letter-spacing:normal;text-transform:none}
.ol-menu-horizontal${guard} li.ol-tiles img{display:block;width:100%;height:auto;aspect-ratio:16/10;object-fit:cover;margin-bottom:.5rem;border-radius:var(--radius)}
/* Onglets : les sous-éléments à gauche, les liens de celui qui est actif à droite. */
.ol-menu-horizontal${guard}>nav>ul>li.ol-tabs>ul{width:min(44rem,100vw - 2rem);min-height:16rem;padding:.5rem 0}
.ol-menu-horizontal${guard}>nav>ul>li.ol-tabs>ul>li{position:static;width:14rem;padding:0 1rem}
.ol-menu-horizontal${guard}>nav>ul>li.ol-tabs>ul>li:is(:hover,:focus-within,.is-open),.ol-menu-horizontal${guard}>nav>ul>li.ol-tabs>ul:not(:has(>li:is(:hover,:focus-within,.is-open)))>li.ol-tab-first{background:var(--surface)}
.ol-menu-horizontal${guard}>nav>ul>li.ol-tabs>ul>li.ol-panel-head{padding-block:.25rem .5rem;font-family:var(--font-heading);font-weight:var(--heading-weight)}
.ol-menu-horizontal${guard}>nav>ul>li.ol-tabs>ul>li>ul{position:absolute;top:0;bottom:0;left:14rem;right:0;min-width:0;margin:0;padding:.5rem 1.25rem;overflow:auto;background:none;border:0;border-inline-start:1px solid var(--border);border-radius:0;box-shadow:none}
.ol-menu-horizontal${guard}>nav>ul>li.ol-tabs>ul:not(:has(>li:is(:hover,:focus-within,.is-open)))>li.ol-tab-first>ul{display:flex}
.ol-menu-horizontal${guard} li.ol-tabs li li>.ol-menu-desc{display:block;margin:-.25rem 0 .4rem;font-size:.875rem;line-height:1.4;color:var(--muted)}`;

/** Styles communs à tous les thèmes. Ils ne dépendent que des variables du thème. */
export const BASE_CSS = `
*,*::before,*::after{box-sizing:border-box}
html{font-size:var(--base);-webkit-text-size-adjust:100%;scroll-behavior:smooth}
body{margin:0;background:var(--bg);color:var(--text);font-family:var(--font-body);line-height:var(--lh);overflow-wrap:break-word;overflow-x:clip}
h1,h2,h3,h4{font-family:var(--font-heading);font-weight:var(--heading-weight);line-height:1.15;margin:0;text-wrap:balance;color:var(--ol-heading-color);text-transform:var(--ol-heading-transform);letter-spacing:var(--ol-heading-spacing)}
h1{font-size:clamp(min(1.9rem,var(--ol-h1,var(--h1))),7vw,var(--ol-h1,var(--h1)))}h2{font-size:clamp(min(1.5rem,var(--ol-h2,var(--h2))),5vw,var(--ol-h2,var(--h2)))}h3{font-size:var(--ol-h3,var(--h3))}h4{font-size:var(--ol-h4,var(--h4))}
p{margin:0 0 1em}img{max-width:100%;height:auto;display:block}
a{color:var(--ol-link-color,var(--primary));text-decoration-line:var(--ol-link-decoration,underline);text-underline-offset:.18em}
a:where(:hover){color:var(--ol-link-hover,var(--ol-link-color,var(--primary)))}
:focus-visible{outline:3px solid var(--accent);outline-offset:2px}
.ol-skip{position:absolute;left:-9999px}.ol-skip:focus{left:1rem;top:1rem;z-index:100;background:var(--bg);padding:.5rem 1rem}
.ol-section{padding:calc(var(--space)*2) 0;border:0 solid var(--border);position:relative}
.ol-site-header .ol-section,.ol-site-footer .ol-section{padding:var(--space) 0}
.ol-site-header{background:var(--ol-header-bg);color:var(--ol-header-text);position:var(--ol-header-position);top:0;z-index:var(--ol-header-z);border-bottom:var(--ol-header-border,0) solid var(--border)}
.ol-site-footer{background:var(--ol-footer-bg);color:var(--ol-footer-text)}
.ol-sidebar{background:var(--ol-sidebar-bg);color:var(--ol-sidebar-text)}.ol-sidebar :is(h1,h2,h3,h4){color:var(--ol-sidebar-text,var(--ol-heading-color))}
.ol-site-header :is(h1,h2,h3,h4){color:var(--ol-header-text,var(--ol-heading-color))}.ol-site-footer :is(h1,h2,h3,h4){color:var(--ol-footer-text,var(--ol-heading-color))}
.ol-grid{display:grid;grid-template-columns:repeat(12,minmax(0,1fr));gap:var(--gap,calc(var(--space)*1.5));margin:0 auto;padding:0 max(var(--space),16px)}
.ol-grid-contained{max-width:calc(var(--container) + 2*max(var(--space),16px))}
.ol-b{min-width:0;border:0 solid var(--border)}
.ol-collapse-head{display:flex;align-items:center;justify-content:space-between;gap:1rem;margin:0 auto;padding:0 max(var(--space),16px)}
.ol-collapse-contained{max-width:calc(var(--container) + 2*max(var(--space),16px))}
.ol-collapse-head h2{min-width:0}
summary.ol-collapse-head{cursor:pointer;list-style:none}summary.ol-collapse-head::-webkit-details-marker{display:none}
.ol-collapse-head::after{content:"";flex:none;width:.6rem;height:.6rem;margin-inline-end:.25rem;border:solid currentColor;border-width:0 2px 2px 0;transform:rotate(45deg)}
:is(.ol-collapse[open],div.ol-collapse)>.ol-collapse-head{margin-bottom:var(--space)}:is(.ol-collapse[open],div.ol-collapse)>.ol-collapse-head::after{transform:rotate(225deg)}
.ol-b>:last-child,.ol-text>:last-child{margin-bottom:0}
/* Intérieur d'un bloc modèle : sans les marges d'une page; les styles de ses sections gardent la priorité. */
:where(.ol-b-modele) .ol-section,.ol-site-header :where(.ol-b-modele) .ol-section,.ol-site-footer :where(.ol-b-modele) .ol-section{padding:0}
:where(.ol-b-modele) .ol-section+.ol-section{margin-top:var(--space)}
:where(.ol-b-modele) .ol-grid{max-width:none;padding:0}
.ol-b h1 a,.ol-b h2 a,.ol-b h3 a,.ol-b h4 a{color:inherit;text-decoration:none}
.ol-b h1 a:hover,.ol-b h2 a:hover,.ol-b h3 a:hover,.ol-b h4 a:hover{text-decoration:underline}
.ol-subtitle{margin-top:.75em;font-size:1.15em;opacity:.8}
.ol-text h2,.ol-text h3,.ol-text h4{margin:1.4em 0 .5em}.ol-text>:first-child{margin-top:0}
.ol-text blockquote{margin:1.2em 0;padding-inline-start:1.2em;border-inline-start:3px solid var(--accent)}
.ol-text pre{overflow:auto;padding:1em;background:var(--surface);border-radius:var(--radius)}
.ol-text+.ol-button{margin-top:1em}
.ol-button{display:inline-block;padding:var(--ol-button-padding,.7em 1.4em);border:var(--ol-button-border-width,2px) solid var(--ol-button-bg,var(--primary));border-radius:var(--ol-button-radius,var(--radius));font:inherit;font-size:var(--ol-button-size,1em);font-weight:var(--ol-button-weight,600);line-height:1.2;text-transform:var(--ol-button-transform);text-decoration:none;box-shadow:var(--ol-button-shadow,none);cursor:pointer}
.ol-button-solid{background:var(--ol-button-bg,var(--primary));color:var(--ol-button-text,var(--on-primary))}.ol-button-outline{background:transparent;color:var(--ol-button-bg,var(--primary))}
.ol-button:hover{filter:var(--ol-button-hover,brightness(.92))}
.ol-menu{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:.5rem 2rem}
.ol-brand{font-family:var(--font-heading);font-weight:var(--heading-weight);font-size:1.25rem;color:inherit;text-decoration:none}
.ol-brand{display:flex;align-items:center;gap:.6rem}.ol-brand img{width:auto;height:2.5rem;max-width:12rem;object-fit:contain}
.ol-menu ul,.ol-footer nav ul{list-style:none;margin:0;padding:0;display:flex;flex-wrap:wrap;gap:.25rem 1.5rem}
.ol-menu{position:relative}.ol-menu li{position:relative}.ol-menu nav a,.ol-menu nav span{display:block;padding:.4rem 0;color:inherit;text-decoration:none}
.ol-menu nav a:hover,.ol-menu nav a[aria-current]{text-decoration:underline;text-decoration-thickness:2px;text-underline-offset:.4em}
.ol-menu>nav>ul>li>a,.ol-menu>nav>ul>li>span,.ol-menu>nav>ul>li>.ol-menu-item>:first-child{font-size:var(--ol-menu-size,1em);font-weight:var(--ol-menu-weight);text-transform:var(--ol-menu-transform)}
.ol-menu nav a:hover,.ol-menu nav a[aria-current]{color:var(--ol-menu-hover)}
.ol-menu-item{display:flex;align-items:center;justify-content:space-between;gap:.35rem}
/* Un libellé sans adresse n'est pas du texte à sélectionner : main s'il ouvre un sous-menu, flèche sinon. */
.ol-menu nav span{cursor:default}
:is(.ol-menu-horizontal,.ol-menu-flyout,.ol-menu-accordion) .ol-menu-item>span{cursor:pointer}
.ol-menu-horizontal li.ol-panel li .ol-menu-item>span{cursor:default}
.ol-sub-toggle{display:none;flex:none;width:1.5rem;height:1.5rem;padding:0;background:none;color:inherit;border:0;cursor:pointer}
.js .ol-sub-toggle{display:grid;place-items:center}
.ol-sub-toggle::before{content:"";width:.4rem;height:.4rem;border:solid currentColor;border-width:0 2px 2px 0;transform:translateY(-.1rem) rotate(45deg)}
.ol-sub-toggle[aria-expanded=true]::before{transform:translateY(.1rem) rotate(225deg)}
:is(.ol-menu-horizontal,.ol-menu-flyout) li ul{display:none;position:absolute;z-index:20;min-width:13rem;margin:0;padding:.5rem 1rem;background:var(--bg);color:var(--text);border:1px solid var(--border);border-radius:var(--radius);box-shadow:0 8px 24px #0000001f;flex-direction:column;flex-wrap:nowrap;gap:0;text-align:start}
.ol-menu-horizontal>nav>ul>li>ul{top:100%;left:-1rem}
:is(.ol-menu-horizontal,.ol-menu-flyout) li li>ul,.ol-menu-flyout>nav>ul>li>ul{top:-.5rem;left:calc(100% + 1rem)}
/* Le script pose la classe ol-flip sur un sous-menu qui sortirait de l'écran à droite. */
.ol-menu-horizontal>nav>ul>li.ol-flip>ul{left:auto;right:-1rem}
:is(.ol-menu-horizontal,.ol-menu-flyout) li li.ol-flip>ul,.ol-menu-flyout>nav>ul>li.ol-flip>ul{left:auto;right:calc(100% + 1rem)}
.ol-menu-horizontal li li .ol-sub-toggle::before,.ol-menu-flyout .ol-sub-toggle::before{transform:rotate(-45deg)}
/* « Au clic » : le survol et le focus n'ouvrent plus, sauf sans JavaScript. */
:is(.ol-menu-horizontal,.ol-menu-flyout):where(:not(.ol-open-click)) li:hover>ul,:is(.ol-menu-horizontal,.ol-menu-flyout):where(:not(.ol-open-click)) li:focus-within>ul,html:where(:not(.js)) :is(.ol-menu-horizontal,.ol-menu-flyout) li:hover>ul,html:where(:not(.js)) :is(.ol-menu-horizontal,.ol-menu-flyout) li:focus-within>ul,:is(.ol-menu-horizontal,.ol-menu-flyout) li.is-open>ul{display:flex}
:is(.ol-menu-horizontal,.ol-menu-flyout) li.is-closed>ul{display:none}
/* Panneau : sous son élément, une colonne de largeur fixe par sous-élément; au-delà de la largeur permise, les colonnes passent à la ligne. */
.ol-menu-desc{display:none}
.ol-menu-horizontal>nav>ul>li.ol-panel>ul{flex-direction:row;flex-wrap:wrap;align-items:stretch;width:max-content;max-width:min(50rem,100vw - 2rem);overflow:hidden;gap:1rem 0;padding:.9rem 0 1.1rem}
.ol-menu-horizontal>nav>ul>li.ol-panel>ul>li{flex:0 0 12rem;max-width:100%;margin-inline-start:-1px;padding:0 1rem;border-inline-start:1px solid var(--border)}
.ol-menu-horizontal>nav>ul>li.ol-panel>ul>li.ol-panel-head{flex:0 0 100%;contain:inline-size;padding:0 1rem .6rem;border:0 solid var(--border);border-bottom-width:1px;font-family:var(--font-heading);font-weight:var(--heading-weight)}
.ol-menu-horizontal li.ol-panel li>ul{display:flex;position:static;min-width:0;padding:0;margin-top:.5rem;gap:.9rem;border:0;box-shadow:none;background:none}
.ol-menu-horizontal li.ol-panel li a,.ol-menu-horizontal li.ol-panel li span{padding:0}
.ol-menu-horizontal li.ol-panel li:not(.ol-panel-head)>a,.ol-menu-horizontal li.ol-panel li li>.ol-menu-item>:first-child{color:var(--primary);font-weight:700}
.ol-menu-horizontal>nav>ul>li.ol-panel>ul>li.has-children>.ol-menu-item>:first-child{color:var(--muted);font-size:.8rem;font-weight:600;letter-spacing:.04em;text-transform:uppercase}
.ol-menu-horizontal li.ol-panel li>.ol-menu-desc{display:block;margin:.15rem 0 0;font-size:.875rem;line-height:1.4;color:var(--muted)}
.ol-menu-horizontal li.ol-panel li .ol-sub-toggle{display:none}
.ol-menu-vertical ul{flex-direction:column}.ol-menu-vertical li ul{padding-inline-start:1rem}.ol-menu-vertical:not(.ol-menu-accordion,.ol-menu-flyout) .ol-sub-toggle{display:none}
/* Vertical : logo et liens sur toute la largeur; panier et compte côte à côte au bas, le menu du compte s'ouvrant vers le haut. */
.ol-menu-vertical{justify-content:flex-start;column-gap:.5rem}.ol-menu-vertical>.ol-brand,.ol-menu-vertical>nav{flex:0 0 100%;min-width:0}
/* En volet, les liens gardent leur largeur : le sous-menu s'ouvre à côté d'eux, pas au bout du bloc. */
.ol-menu-flyout>nav>ul{width:max-content;max-width:100%}
/* Sections : chaque élément principal qui a un sous-menu devient un titre suivi de ses liens. */
.ol-menu-sections>nav>ul{gap:.25rem}.ol-menu-sections>nav>ul>li.has-children{padding-block:.5rem}
.ol-menu-sections>nav>ul>li.has-children:not(:first-child),.ol-menu-sections>nav>ul>li.has-children+li:not(.has-children){border-top:1px solid var(--border);margin-top:.25rem;padding-top:.75rem}
.ol-menu-sections>nav>ul>li.has-children>.ol-menu-item>:first-child{font-size:.8rem;font-weight:700;letter-spacing:.05em;text-transform:uppercase;opacity:.7}
.ol-menu-sections>nav>ul>li.has-children>ul{padding-inline-start:0}
.js .ol-menu-accordion li:not(.is-open)>ul{display:none}
.ol-menu nav img{display:none}
/* Alignement des liens dans la barre. */
:is(.ol-align-left,.ol-align-center,.ol-align-right,.ol-align-justify)>nav{flex:1}
.ol-align-center>nav>ul{justify-content:center}.ol-align-right>nav>ul{justify-content:flex-end}.ol-align-justify>nav>ul{justify-content:space-between}
/* Style des liens du premier niveau. */
.ol-links-pill>nav>ul>li>:is(a,span),.ol-links-pill>nav>ul>li>.ol-menu-item>:first-child,.ol-links-boxed>nav>ul>li>:is(a,span),.ol-links-boxed>nav>ul>li>.ol-menu-item>:first-child{padding:.4rem .9rem;border:1px solid transparent;border-radius:999px}
.ol-links-boxed>nav>ul>li>:is(a,span),.ol-links-boxed>nav>ul>li>.ol-menu-item>:first-child{border-color:currentColor;border-radius:var(--radius)}
.ol-links-pill>nav>ul>li>:is(a,span):hover,.ol-links-pill>nav>ul>li>.ol-menu-item>:first-child:hover,.ol-links-pill>nav>ul>li>:is(a,span)[aria-current],.ol-links-pill>nav>ul>li>.ol-menu-item>:first-child[aria-current]{background:var(--primary);color:var(--on-primary);text-decoration:none}
.ol-links-boxed>nav>ul>li>:is(a,span):hover,.ol-links-boxed>nav>ul>li>.ol-menu-item>:first-child:hover,.ol-links-boxed>nav>ul>li>:is(a,span)[aria-current],.ol-links-boxed>nav>ul>li>.ol-menu-item>:first-child[aria-current]{background:var(--surface);text-decoration:none}
.ol-links-divided>nav>ul{column-gap:0}.ol-links-divided>nav>ul>li{padding-inline:1rem}.ol-links-divided>nav>ul>li+li{border-inline-start:1px solid var(--border)}
.ol-links-divided.ol-menu-vertical>nav>ul>li{padding-inline:0}.ol-links-divided.ol-menu-vertical>nav>ul>li+li{border-inline-start:0;border-top:1px solid var(--border)}
.ol-menu-toggle{display:none;font:inherit;padding:.5rem;background:transparent;color:inherit;border:0;border-radius:var(--ol-button-radius,var(--radius));cursor:pointer}.ol-menu-toggle svg{display:block;width:1.5rem;height:1.5rem}
.ol-account{position:relative}.ol-menu:has(>.ol-account)>.ol-brand~nav{margin-inline-start:auto}
.ol-account>summary{display:grid;place-items:center;width:2.5rem;height:2.5rem;cursor:pointer;list-style:none}
.ol-account>summary::-webkit-details-marker{display:none}.ol-account svg{width:1.5rem;height:1.5rem}
.ol-account>div{position:absolute;z-index:30;top:calc(100% + .4rem);right:0;display:flex;flex-direction:column;align-items:flex-start;gap:.6rem;min-width:13rem;padding:.9rem 1rem;background:var(--bg);color:var(--text);border:1px solid var(--border);border-radius:var(--radius);box-shadow:0 8px 24px #0000001f;text-align:start}
.ol-account>div>*{margin:0}.ol-account p{font-weight:700}.ol-account a{color:inherit;text-decoration:none}.ol-account a:hover{text-decoration:underline}.ol-account .ol-link-button{color:inherit;text-decoration:none}
.ol-menu-vertical .ol-account>div{right:auto;left:0;top:auto;bottom:calc(100% + .4rem)}
.ol-menu:has(>.ol-cart-link)>.ol-brand~nav{margin-inline-start:auto}.ol-cart-link{position:relative;display:grid;place-items:center;width:2.5rem;height:2.5rem;color:inherit}.ol-cart-link svg{width:1.5rem;height:1.5rem}.ol-cart-count{position:absolute;top:0;right:0;min-width:1.2rem;padding:0 .25rem;border-radius:999px;background:var(--primary);color:var(--on-primary);font-size:.75rem;font-weight:700;line-height:1.2rem;text-align:center}
/* Barres latérales : empilées sous le contenu; en colonnes sur grand écran; en tiroirs sur petit écran quand le script est là. */
.ol-layout{display:flex;flex-direction:column}.ol-layout>main{min-width:0}
.ol-sidebar{order:1;position:relative;display:flex;flex-direction:column;min-width:0;border:0 solid var(--border)}
.ol-sidebar-body{flex:1;min-width:0}
.ol-sidebar .ol-section{padding:var(--space) 0}
.ol-sidebar .ol-grid{grid-template-columns:minmax(0,1fr);max-width:none}
/* Une seule colonne, dans l'ordre de lecture : !important l'emporte aussi sur les placements quand le thème a des couches. */
.ol-sidebar .ol-grid>.ol-b{grid-column:1/-1!important;grid-row:auto!important}
.ol-sidebar :is(.ol-cards,.ol-products),.ol-sidebar .ol-list .ol-card:has(>img){grid-template-columns:minmax(0,1fr)}
.ol-sidebar .ol-field-half{flex-basis:100%}.ol-sidebar .ol-hero{padding:var(--space)}
/* La pleine largeur d'une bannière s'arrête aux barres. */
.ol-layout .ol-hero.ol-hero-full{width:100%;max-width:100%;margin-inline:0}
.ol-sidebar-toggle,.ol-sidebar-resizer{display:none}
.ol-sidebar-toggle{flex:none;place-items:center;width:2.25rem;height:2.25rem;padding:0;background:var(--bg);color:var(--text);border:1px solid var(--border);border-radius:var(--radius);cursor:pointer}
.ol-sidebar-toggle::before{content:"";width:.55rem;height:.55rem;border:solid currentColor;border-width:0 0 2px 2px;transform:rotate(45deg)}
.ol-sidebar-right .ol-sidebar-toggle::before{transform:rotate(225deg)}
@media (min-width:1024px){
.js .ol-layout{flex-direction:row;align-items:stretch}.js .ol-layout>main{flex:1}
.js .ol-sidebar{flex:none;width:var(--ol-width,var(--ol-sidebar-width));max-width:35vw}
.ol-sidebar-left{--ol-width:var(--ol-left-width)}.ol-sidebar-right{--ol-width:var(--ol-right-width)}
.js .ol-sidebar-left{order:-1;border-inline-end-width:1px}.js .ol-sidebar-right{border-inline-start-width:1px}
.ol-sidebars-ready .ol-sidebar-toggle{display:grid;position:sticky;top:.5rem;z-index:2;margin:.5rem .5rem 0}
.ol-sidebar-left .ol-sidebar-toggle{align-self:flex-end}.ol-sidebar-right .ol-sidebar-toggle{align-self:flex-start}
.ol-sidebars-ready .ol-sidebar-resizer{display:block;position:absolute;top:0;bottom:0;width:10px;z-index:3;cursor:col-resize;touch-action:none}
.ol-sidebar-left .ol-sidebar-resizer{right:-5px}.ol-sidebar-right .ol-sidebar-resizer{left:-5px}
.ol-sidebar-resizer:hover,.ol-sidebar-resizer:focus-visible{background:linear-gradient(to right,transparent 3px,var(--accent) 3px 7px,transparent 7px)}
/* Repliée : un rail avec son bouton. L'état choisi par la personne l'emporte sur celui par défaut. */
.ol-sidebars-ready:not(.ol-left-open) .ol-sidebar-left.ol-collapsed,.ol-sidebars-ready.ol-left-closed .ol-sidebar-left,.ol-sidebars-ready:not(.ol-right-open) .ol-sidebar-right.ol-collapsed,.ol-sidebars-ready.ol-right-closed .ol-sidebar-right{width:3.25rem}
.ol-sidebars-ready:not(.ol-left-open) .ol-sidebar-left.ol-collapsed>:not(.ol-sidebar-toggle),.ol-sidebars-ready.ol-left-closed .ol-sidebar-left>:not(.ol-sidebar-toggle),.ol-sidebars-ready:not(.ol-right-open) .ol-sidebar-right.ol-collapsed>:not(.ol-sidebar-toggle),.ol-sidebars-ready.ol-right-closed .ol-sidebar-right>:not(.ol-sidebar-toggle){display:none}
.ol-sidebars-ready:not(.ol-left-open) .ol-sidebar-left.ol-collapsed>.ol-sidebar-toggle,.ol-sidebars-ready.ol-left-closed .ol-sidebar-left>.ol-sidebar-toggle{transform:scaleX(-1)}
.ol-sidebars-ready:not(.ol-right-open) .ol-sidebar-right.ol-collapsed>.ol-sidebar-toggle,.ol-sidebars-ready.ol-right-closed .ol-sidebar-right>.ol-sidebar-toggle{transform:scaleX(-1)}
}
@media (max-width:1023px){
.ol-sidebars-ready .ol-sidebar{position:static;display:block;background:none}
.ol-sidebars-ready .ol-sidebar-toggle{display:grid;position:fixed;bottom:1rem;z-index:62;width:3rem;height:3rem;border-radius:999px;box-shadow:0 4px 14px #0000003d}
.ol-sidebars-ready .ol-sidebar-left .ol-sidebar-toggle{left:1rem;transform:scaleX(-1)}.ol-sidebars-ready .ol-sidebar-right .ol-sidebar-toggle{right:1rem;transform:scaleX(-1)}
.ol-sidebars-ready .ol-sidebar.is-open .ol-sidebar-toggle{transform:none}
.ol-sidebars-ready .ol-sidebar-body{position:fixed;top:0;bottom:0;z-index:61;width:min(85vw,var(--ol-sidebar-width));overflow:auto;overscroll-behavior:contain;padding-bottom:4.5rem;background:var(--ol-sidebar-bg,var(--bg));box-shadow:0 0 30px #0000004d;visibility:hidden;transition:transform .2s,visibility .2s}
.ol-sidebars-ready .ol-sidebar-left .ol-sidebar-body{left:0;transform:translateX(-105%)}.ol-sidebars-ready .ol-sidebar-right .ol-sidebar-body{right:0;transform:translateX(105%)}
.ol-sidebars-ready .ol-sidebar.is-open .ol-sidebar-body{visibility:visible;transform:none}
/* Le tiroir couperait un sous-menu qui flotte : il se déplie sur place. */
.ol-sidebars-ready .ol-sidebar :is(.ol-menu-horizontal,.ol-menu-flyout) li ul{position:static;width:auto;min-width:0;padding:0 0 0 1rem;border:0;box-shadow:none;background:none;color:inherit}
}
/* Dans une barre, le menu reste déplié : le tiroir sert déjà de repli. */
.ol-sidebars-ready .ol-sidebar .ol-menu-collapse .ol-menu-toggle{display:none}.ol-sidebars-ready .ol-sidebar .ol-menu-collapse nav{display:block;flex:0 0 100%}
.ol-cards{display:grid;grid-template-columns:repeat(var(--cols,3),minmax(0,1fr));gap:calc(var(--space)*1.5)}
.ol-list{display:grid;gap:calc(var(--space)*1.5)}
.ol-card{background:var(--ol-card-bg,var(--surface));color:var(--ol-card-text,var(--text));border:var(--ol-card-border-width,0) solid var(--ol-card-border-color,var(--border));border-radius:var(--ol-card-radius,var(--radius));box-shadow:var(--ol-card-shadow,none);overflow:hidden}
.ol-card:hover{box-shadow:var(--ol-card-hover-shadow,var(--ol-card-shadow,none))}.ol-card :is(h2,h3,h4){color:var(--ol-card-text,var(--ol-heading-color))}
.ol-card>img{width:100%;aspect-ratio:16/10;object-fit:cover}
.ol-card-body{padding:var(--ol-card-padding,calc(var(--space)*1.25))}.ol-card-body>*{margin:0 0 .5em}.ol-card-body>:last-child{margin-bottom:0}
.ol-card time,.ol-meta{font-size:.875em;color:var(--muted)}
.ol-list .ol-card{display:grid;grid-template-columns:minmax(0,1fr)}.ol-list .ol-card:has(>img){grid-template-columns:minmax(120px,1fr) 3fr}
.ol-list .ol-card>img{height:100%}
.ol-titles{margin:0;padding-inline-start:1.2em}.ol-pagination{display:flex;justify-content:center;gap:1.5rem;margin-top:calc(var(--space)*2)}
.ol-figure{margin:0}.ol-figure img{width:100%;border-radius:var(--radius)}.ol-figure figcaption{margin-top:.5em;font-size:.875em;color:var(--muted)}
.ol-zoom{display:block;cursor:zoom-in}
.ol-lightbox{box-sizing:border-box;width:100%;height:100%;max-width:none;max-height:none;margin:0;padding:3.5rem 1rem 1rem;border:0;background:#000000e6;color:#fff;overflow:hidden;touch-action:pan-y pinch-zoom}
.ol-lightbox[open]{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:.75rem}.ol-lightbox::backdrop{background:transparent}
.ol-lightbox img{flex:1;min-height:0;width:100%;object-fit:contain}.ol-lightbox p{margin:0;text-align:center}
.ol-lightbox button{position:absolute;display:grid;place-items:center;width:2.75rem;height:2.75rem;padding:0;font:inherit;font-size:1.8rem;line-height:1;background:#0009;color:#fff;border:1px solid #fff6;border-radius:50%;cursor:pointer}
.ol-lightbox-close{top:.5rem;right:.5rem}.ol-lightbox-prev{left:.5rem;top:50%}.ol-lightbox-next{right:.5rem;top:50%}
.ol-separator{display:flex;align-items:center}.ol-separator hr{width:100%;border:0;margin:0}
.ol-index-title{font-weight:700;margin-bottom:.5em}.ol-index ul{list-style:none;padding:0;margin:0}.ol-index ol{margin:0;padding-inline-start:1.4em}.ol-index li{margin:.3em 0}
.ol-footer nav li ul{flex-direction:column;gap:.15rem;padding-inline-start:1rem;font-size:.9em}
.ol-footer-main{display:flex;flex-wrap:wrap;justify-content:space-between;gap:calc(var(--space)*1.5)}.ol-footer a{color:inherit}
.ol-copyright{margin:calc(var(--space)*1.5) 0 0;font-size:.875em;opacity:.8}
.ol-form{display:flex;flex-wrap:wrap;gap:var(--ol-form-gap,var(--space))}.ol-field{flex:1 1 100%;min-width:0;border:0;margin:0;padding:0}.ol-field-half{flex:1 1 calc(50% - var(--ol-form-gap,var(--space)))}
.ol-field>label:not(.ol-check),.ol-field legend{display:block;font-size:var(--ol-label-size,1em);font-weight:var(--ol-label-weight,600);text-transform:var(--ol-label-transform);color:var(--ol-label-color);margin-bottom:.35em;padding:0}
.ol-field input:not([type=checkbox],[type=radio]),.ol-field textarea,.ol-field select{width:100%;padding:var(--ol-field-padding,.65em .8em);font:inherit;font-size:var(--ol-field-size,1em);color:var(--ol-field-text,var(--text));background:var(--ol-field-bg,var(--bg));border-style:solid;border-width:var(--ol-field-border-width,1px);border-color:var(--ol-field-border-color,color-mix(in srgb,var(--text) 50%,var(--bg)));border-radius:var(--ol-field-radius,var(--radius))}
.ol-field textarea{border-radius:min(var(--ol-field-radius,var(--radius)),max(var(--radius),18px))}
.ol-field input{accent-color:var(--ol-check-color,auto)}.ol-field :focus-visible,.ol-table-tools :focus-visible{outline-color:var(--ol-field-focus,var(--accent))}
.ol-form>.ol-button,.ol-member>.ol-button{width:var(--ol-submit-width,auto)}
.ol-check{display:flex;gap:.5em;align-items:baseline;margin:.25em 0}.ol-field small{display:block;margin-top:.3em;opacity:.8}.ol-required{color:var(--accent)}
.ol-member{display:flex;flex-direction:column;gap:var(--ol-form-gap,var(--space));max-width:28rem;margin-block:var(--space)}.ol-member .ol-field{flex:0 0 auto}.ol-member .ol-button{align-self:flex-start}.ol-fields{display:flex;flex-wrap:wrap;gap:var(--ol-form-gap,var(--space));flex:1 1 100%}.ol-member .ol-fields>.ol-field{flex:1 1 100%}.ol-member .ol-fields>.ol-field-half{flex:1 1 calc(50% - var(--ol-form-gap,var(--space)))}
.ol-login{display:flex;flex-direction:column;align-items:flex-start}.ol-login-center{align-items:center}.ol-login-right{align-items:flex-end}
.ol-newsletter>p{margin:0 0 .5em}.ol-newsletter-title{font-weight:700}
.ol-login-form>form.ol-member{width:100%;margin-block:0 var(--space)}.ol-login-title{font-weight:700}
.ol-login>span,.ol-login>a,.ol-login>form{margin:0}.ol-login:has(>span),.ol-login-link{flex-direction:row;flex-wrap:wrap;align-items:center;gap:.5rem 1rem}
.ol-login-center:has(>span),.ol-login-link.ol-login-center{justify-content:center}.ol-login-right:has(>span),.ol-login-link.ol-login-right{justify-content:flex-end}
.ol-search{display:flex;flex-wrap:wrap;gap:.5rem}.ol-search-center{justify-content:center}.ol-search-right{justify-content:flex-end}
.ol-search input{flex:1 1 12rem;max-width:28rem;min-width:0;padding:var(--ol-field-padding,.65em .8em);font:inherit;font-size:var(--ol-field-size,1em);color:var(--ol-field-text,var(--text));background:var(--ol-field-bg,var(--bg));border-style:solid;border-width:var(--ol-field-border-width,1px);border-color:var(--ol-field-border-color,color-mix(in srgb,var(--text) 50%,var(--bg)));border-radius:var(--ol-field-radius,var(--radius))}
.ol-post>.ol-search{margin-bottom:calc(var(--space)*1.5)}
.ol-lang ul{display:flex;flex-wrap:wrap;gap:1rem;list-style:none;margin:0;padding:0}.ol-lang-center ul{justify-content:center}.ol-lang-right ul{justify-content:flex-end}.ol-lang a[aria-current]{font-weight:700;text-decoration:none}
.ol-results{list-style:none;margin:0;padding:0}.ol-results li{padding:calc(var(--space)*1.25) 0;border-bottom:1px solid var(--border)}.ol-results h2{margin:0 0 .35em;font-size:1.25em}.ol-results p{margin:0}
.ol-link-button{font:inherit;padding:0;background:none;border:0;color:var(--primary);text-decoration:underline;cursor:pointer}
.ol-category{max-width:var(--container);margin:0 auto;padding:calc(var(--space)*3) max(var(--space),16px)}.ol-category>header{margin-bottom:calc(var(--space)*2)}.ol-category>header p{margin:.75em 0 0;color:var(--muted)}
.ol-category-subs{display:flex;flex-wrap:wrap;gap:.5rem 1.25rem;list-style:none;margin:1em 0 0;padding:0}
.ol-poll{display:flex;flex-direction:column;gap:var(--ol-form-gap,var(--space))}.ol-poll>*{margin:0}.ol-poll-results h3{font-size:1.1em;margin:0 0 .5em}.ol-poll-results ul{list-style:none;margin:0 0 var(--space);padding:0;display:grid;gap:.6em}.ol-poll-label{display:flex;justify-content:space-between;gap:1em}.ol-poll-bar{display:block;height:.6em;background:color-mix(in srgb,var(--text) 12%,transparent);border-radius:var(--radius);overflow:hidden}.ol-poll-bar>span{display:block;height:100%;background:var(--primary)}
.ol-hp{position:absolute;left:-9999px}.ol-form-status{flex:1 1 100%;margin:0;font-weight:600}.ol-form-status:empty{display:none}
.ol-form-status[data-state=error]{border-inline-start:4px solid #c62828;padding-inline-start:.75em}.ol-form-status[data-state=ok]{border-inline-start:4px solid var(--accent);padding-inline-start:.75em}
.ol-modal{width:min(36rem,100% - 2rem);max-height:calc(100% - 2rem);overflow:auto;padding:calc(var(--space)*1.5);background:var(--bg);color:var(--text);border:1px solid var(--border);border-radius:var(--radius);box-shadow:0 16px 48px #0000004d;text-align:start}
.ol-modal::backdrop{background:#0009}.ol-modal>h2{margin:0 2.5rem var(--space) 0}
.ol-modal-close{position:absolute;top:.5rem;right:.5rem;width:2.5rem;height:2.5rem;padding:0;font:inherit;font-size:1.6rem;line-height:1;background:transparent;color:inherit;border:0;border-radius:var(--radius);cursor:pointer}
.ol-modal-link{display:inline;padding:0;font:inherit;background:none;border:0;cursor:pointer;color:var(--ol-link-color,var(--primary));text-decoration-line:var(--ol-link-decoration,underline);text-underline-offset:.18em}.ol-modal-link:hover{color:var(--ol-link-hover,var(--ol-link-color,var(--primary)))}
html:not(.js) .ol-form-modal>[data-modal],html:not(.js) .ol-modal-close{display:none}html.js .ol-nojs{display:none}html:not(.js) .ol-modal{display:block;position:static;width:auto;max-height:none;margin:0}
.ol-table-wrap{overflow-x:auto}table{border-collapse:collapse;width:100%}th,td{text-align:start;padding:.6em .8em;border-bottom:1px solid var(--border);vertical-align:top}th{background:var(--ol-th-bg);color:var(--ol-th-text)}
.ol-post>.ol-section{padding:0}.ol-post>.ol-section .ol-grid{max-width:none;padding:0}
.ol-comments{margin-top:calc(var(--space)*3);padding-top:calc(var(--space)*1.5);border-top:1px solid color-mix(in srgb,var(--text) 15%,transparent)}.ol-comments>ol{list-style:none;padding:0;margin:0 0 var(--space);display:grid;gap:var(--space)}.ol-comments>ol p{margin:.25em 0 0;overflow-wrap:anywhere}.ol-comment-text{white-space:pre-line}.ol-comments>h2{margin:0 0 var(--space)}.ol-comments time{color:var(--muted);margin-inline-start:.5em;font-size:.9em}
.ol-post{max-width:46rem;margin:0 auto;padding:calc(var(--space)*3) max(var(--space),16px)}.ol-post header{margin-bottom:calc(var(--space)*2)}.ol-post header p{color:var(--muted);margin:.75em 0 0}.ol-post .ol-cover{width:100%;border-radius:var(--radius);margin-bottom:calc(var(--space)*2)}
/* La bannière et les vidéos gardent leurs couleurs sur image, quel que soit le thème. */
.ol-hero{position:relative;display:flex;flex-direction:column;justify-content:center;align-items:flex-start;gap:1rem;overflow:hidden;border-radius:var(--radius);padding:calc(var(--space)*3) calc(var(--space)*2);background:var(--surface);text-align:start}
/* Bannière basse : les marges ne doivent pas imposer leur propre hauteur. */
.ol-hero.ol-hero-low{gap:.5rem;padding-block:calc(var(--space)/4)}
.ol-hero>*{position:relative;margin:0;max-width:46rem}
.ol-hero>img,.ol-hero-veil{position:absolute;inset:0;width:100%;height:100%;max-width:none;object-fit:cover}
.ol-hero-image{color:#fff;background:#222}.ol-b .ol-hero-image h1 a,.ol-b .ol-hero-image h2 a{color:inherit}
.ol-hero-veil{background:#000}
.ol-hero-image>:not(img,.ol-hero-veil){text-shadow:0 1px 4px #0009}.ol-hero-image .ol-button{text-shadow:none}
.ol-hero.ol-hero-full{width:100vw;max-width:100vw;margin-inline:calc(50% - 50vw);border-radius:0}
.ol-section:has(>.ol-grid>.ol-b:first-child>.ol-hero-full){padding-top:0}
.ol-table-tools,.ol-table-pager{display:none;flex-wrap:wrap;gap:var(--space);align-items:flex-end}
.js .ol-table-tools,.ol-datatable-preview .ol-table-tools{display:flex;margin-bottom:var(--space)}
.js .ol-table-pager:not([hidden]),.ol-datatable-preview .ol-table-pager{display:flex;justify-content:center;align-items:center;margin-top:var(--space)}
.ol-table-tools label{display:grid;gap:.3em;font-weight:var(--ol-label-weight,600);font-size:var(--ol-label-size,.9em);text-transform:var(--ol-label-transform);color:var(--ol-label-color)}
.ol-table-tools input,.ol-table-tools select{min-height:2.6rem;font:inherit;font-size:var(--ol-field-size,1em);font-weight:400;padding:var(--ol-field-padding,.5em .7em);color:var(--ol-field-text,var(--text));background:var(--ol-field-bg,var(--bg));border-style:solid;border-width:var(--ol-field-border-width,1px);border-color:var(--ol-field-border-color,color-mix(in srgb,var(--text) 50%,var(--bg)));border-radius:var(--ol-field-radius,var(--radius))}
.ol-table-pager button{font:inherit;padding:.4em 1em;background:transparent;color:inherit;border:1px solid currentColor;border-radius:var(--ol-button-radius,var(--radius));cursor:pointer}
.ol-table-pager button:disabled{opacity:.4;cursor:default}
.ol-table-count{margin:.5em 0 0;font-size:.875em;color:var(--muted)}
button.ol-table-sort{font:inherit;font-weight:inherit;color:inherit;background:none;border:0;padding:0;cursor:pointer;text-align:inherit}
button.ol-table-sort::after{content:"↕";margin-inline-start:.4em;opacity:.4}
th[aria-sort=ascending]>.ol-table-sort::after{content:"↑";opacity:1}th[aria-sort=descending]>.ol-table-sort::after{content:"↓";opacity:1}
.ol-datatable-striped tbody tr:nth-child(even){background:var(--surface)}
.ol-hero-lead{font-size:1.2em}
.ol-hero-actions{display:flex;flex-wrap:wrap;gap:.75rem}
.ol-hero-image .ol-button-outline{color:#fff;border-color:#fff}.ol-hero-image :is(h1,h2,h3,h4){color:inherit}
.ol-hero-center{align-items:center;text-align:center}.ol-hero-center .ol-hero-actions{justify-content:center}
.ol-accordion details{border-bottom:1px solid var(--ol-accordion-line,var(--border))}.ol-accordion details:first-child{border-top:1px solid var(--ol-accordion-line,var(--border))}
.ol-accordion summary{cursor:pointer;font-weight:600;padding:1em 0}
.ol-accordion .ol-text{padding-bottom:1em}
.ol-grid.ol-grid-tab{max-width:none;padding:0}
.ol-tablist{display:none;flex-wrap:wrap;gap:.25em;border-bottom:1px solid var(--border);margin-bottom:var(--space)}
.js .ol-tablist{display:flex}
.ol-tablist button{font:inherit;font-weight:600;color:var(--muted);background:none;border:0;border-bottom:3px solid transparent;margin-bottom:-1px;padding:.6em 1em;cursor:pointer}
.ol-tablist button:hover{color:var(--text)}
.ol-tablist button[aria-selected=true]{color:var(--text);border-bottom-color:var(--primary)}
.ol-tab-title{font-weight:700}
.js .ol-tabset>[role=tabpanel]>.ol-tab-title{display:none}
.js .ol-tabset>[role=tabpanel][data-off]{display:none}
.ol-tabset>[role=tabpanel]+[role=tabpanel]{margin-top:var(--space)}
.js .ol-tabset>[role=tabpanel]+[role=tabpanel]{margin-top:0}
.ol-cards-outline .ol-card{background:transparent;border:var(--ol-card-border-width,1px) solid var(--ol-card-border-color,var(--border))}
.ol-cards-center{text-align:center}
.ol-card-text{white-space:pre-line}
.ol-map>*{margin:0 0 .75em}.ol-map>:last-child{margin-bottom:0}.ol-map address{font-style:normal;white-space:pre-line}.ol-map-hours{white-space:pre-line}
.ol-map-frame{position:relative;aspect-ratio:16/9;overflow:hidden;border-radius:var(--radius);background:var(--surface);border:1px solid var(--border)}
.ol-map-frame>*{position:absolute;inset:0;width:100%;height:100%;border:0}
.ol-map-show{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:.6em;color:var(--text);text-decoration:none}.ol-map-show small{color:var(--muted)}
.ol-map-button{padding:.8em 1.3em;border-radius:999px;border:1px solid currentColor;font-weight:600}
.ol-downloads{list-style:none;margin:0;padding:0}.ol-downloads li{padding:.75em 0;border-block-end:1px solid var(--border)}.ol-downloads li:last-child{border:0}.ol-downloads a{font-weight:600}.ol-downloads p{margin:.25em 0 0}
.ol-goal>*{margin:0 0 .5em}.ol-goal>:last-child{margin-bottom:0}.ol-goal-bar{display:block;height:1.2em;overflow:hidden;background:color-mix(in srgb,var(--text) 12%,transparent);border-radius:var(--radius)}.ol-goal-bar>span{display:block;height:100%;background:var(--primary)}.ol-goal-amounts{display:flex;flex-wrap:wrap;justify-content:space-between;gap:.25em 1em}
.ol-countdown{text-align:center}.ol-countdown>*{margin:0 0 .4em}.ol-countdown>:last-child{margin-bottom:0}.ol-countdown-time{font-family:var(--font-heading);font-weight:var(--heading-weight);font-size:clamp(1.6rem,5vw,2.6rem);line-height:1.2;color:var(--primary);font-variant-numeric:tabular-nums}
.ol-sponsors+.ol-sponsors{margin-top:calc(var(--space)*1.5)}.ol-sponsors h3{text-align:center}.ol-sponsors ul{list-style:none;margin:0;padding:0;display:flex;flex-wrap:wrap;justify-content:center;align-items:center;gap:calc(var(--space)*1.5)}.ol-sponsors img{display:block;width:auto;height:auto;max-width:min(100%,var(--logo-w));max-height:var(--logo-h)}.ol-sponsors-gold{--logo-w:16rem;--logo-h:8rem}.ol-sponsors-silver{--logo-w:12rem;--logo-h:5.5rem}.ol-sponsors-bronze{--logo-w:9rem;--logo-h:3.5rem}
.ol-timeline{list-style:none;margin:0;padding:0}.ol-timeline li{position:relative;padding:0 0 calc(var(--space)*1.5) 1.75rem}.ol-timeline li::before{content:"";position:absolute;inset-inline-start:0;top:.35em;width:.8rem;height:.8rem;border-radius:50%;background:var(--primary)}.ol-timeline li:not(:last-child)::after{content:"";position:absolute;inset-inline-start:calc(.4rem - 1px);top:calc(.35em + .8rem);bottom:-.35em;width:2px;background:var(--border)}.ol-timeline li>*{margin:0 0 .25em}.ol-timeline li:last-child{padding-bottom:0}.ol-timeline-date{font-weight:700;color:var(--primary)}.ol-timeline-text{white-space:pre-line}
.ol-sr-only{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
.ol-announcement{--ol-level:var(--primary);position:relative;padding:.8em 1.1em;color:var(--text);background:color-mix(in srgb,var(--ol-level) 10%,var(--bg));border:1px solid var(--border);border-inline-start:6px solid var(--ol-level);border-radius:var(--radius)}
.ol-announcement-warning{--ol-level:#b45309}.ol-announcement-urgent{--ol-level:#b91c1c}
.ol-announcement>*{margin:0 0 .35em}.ol-announcement>:last-child{margin-bottom:0}.ol-announcement-title{display:block}.ol-announcement p{white-space:pre-line}
.ol-products{display:grid;grid-template-columns:repeat(var(--cols,3),minmax(0,1fr));gap:calc(var(--space)*1.5);list-style:none;margin:0;padding:0}
.ol-products a{display:flex;flex-direction:column;gap:.25em;color:inherit;text-decoration:none}.ol-products img,.ol-product-noimage{width:100%;aspect-ratio:1;object-fit:cover;border-radius:var(--radius);background:var(--surface)}.ol-product-name{font-weight:600}
.ol-products.ol-products-list{grid-template-columns:minmax(0,1fr)}.ol-products-list a{flex-direction:row;flex-wrap:wrap;align-items:center;gap:var(--space)}.ol-products-list img,.ol-products-list .ol-product-noimage{width:6rem}.ol-products-list .ol-product-name{flex:1 1 8rem}
.ol-shop-choices a[aria-current]{font-weight:700;color:inherit;text-decoration:none}
.ol-product-images{display:flex;flex-wrap:wrap;gap:var(--space)}.ol-product-images img{flex:1 1 9rem;max-width:100%;min-width:0;border-radius:var(--radius)}.ol-product-images img:first-child{flex-basis:100%}
.ol-cart-line{display:flex;flex-wrap:wrap;gap:var(--space);align-items:flex-start;padding:var(--space) 0;border-block-end:1px solid var(--border)}.ol-cart-line img{width:5rem;aspect-ratio:1;object-fit:cover;border-radius:var(--radius)}.ol-cart-line>div{flex:1 1 12rem}.ol-cart-line p{margin:0}.ol-cart-line form{display:flex;gap:.5em;align-items:center}.ol-cart-line input{width:5rem;font:inherit;padding:.4em}
.ol-totals{margin-inline-start:auto;max-width:22rem}.ol-totals th{text-align:start}.ol-totals :is(td,th):last-child{text-align:end}.ol-text-pre{white-space:pre-line}
/* Un tableau par mode de livraison : seul celui du mode coché reste. */
@supports selector(:has(*)){.ol-summary [class*="ol-totals-"]{display:none}
${Array.from({ length: 20 }, (_, i) => `form:has([data-ship="${i}"]:checked) .ol-totals-${i}`).join(',')}{display:table}}
.ol-shop-message{margin-block:var(--space)}
.ol-shop-bar{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:var(--space);margin-block:var(--space)}.ol-shop-views,.ol-shop-sizes{display:flex;flex-wrap:wrap;align-items:center}.ol-shop-sizes{gap:.4em}
.ol-shop-bar a{display:inline-flex;align-items:center;justify-content:center;gap:.4em;min-width:2.75rem;min-height:2.75rem;padding:0 .9em;color:var(--text);text-decoration:none;border:1px solid var(--border)}.ol-shop-bar a[aria-current]{background:var(--primary);border-color:var(--primary);color:var(--on-primary)}
.ol-shop-views a:first-child{border-radius:var(--radius) 0 0 var(--radius)}.ol-shop-views a+a{border-inline-start:0;border-radius:0 var(--radius) var(--radius) 0}.ol-shop-sizes a{border-radius:var(--radius)}
@media(max-width:700px){.ol-products{grid-template-columns:repeat(min(2,var(--cols,3)),minmax(0,1fr))}}
.ol-events{list-style:none;margin:0;padding:0}.ol-events li{position:relative;padding:1em 0;border-block-end:1px solid var(--border)}.ol-events li:last-child{border:0}
.ol-events li>*{margin:0 0 .25em}.ol-events li>:last-child{margin-bottom:0}.ol-events-date{font-weight:600;color:var(--muted)}.ol-events-text{white-space:pre-line}.ol-events-add{display:inline-block;font-size:.875em}.ol-events-signup{font-weight:600}.ol-events-subscribe{font-size:.875em;overflow-wrap:anywhere}
.ol-events-category{font-size:.8em;font-weight:600;text-transform:uppercase;letter-spacing:.04em;color:var(--primary)}
.ol-events-month+.ol-events-month{margin-top:calc(var(--space)*1.5)}.ol-events-month>h3{margin:0;text-transform:capitalize;border-block-end:2px solid var(--primary)}
.ol-events-cards{list-style:none;margin:0;padding:0}
.ol-date-badge{display:flex;flex-direction:column;align-items:center;justify-content:center;flex:0 0 auto;min-width:3.5rem;padding:.4em .5em;line-height:1.15;border-radius:var(--radius);background:var(--primary);color:var(--on-primary)}.ol-date-badge strong{font-size:1.5em}.ol-date-badge span{font-size:.8em;text-transform:uppercase}
.ol-events-compact{list-style:none;margin:0;padding:0}.ol-events-compact li{display:flex;flex-wrap:wrap;align-items:center;gap:.5em 1em;padding:.6em 0;border-block-end:1px solid var(--border)}.ol-events-compact li:last-child{border:0}.ol-events-compact li>div{min-width:0}.ol-events-compact li>.ol-date-badge+div{flex:1 1 10rem}.ol-events-compact :is(h3,p){margin:0}.ol-events-compact h3{font-size:1.05em}.ol-events-actions{display:flex;flex-wrap:wrap;gap:.25em 1em}
.ol-activity>*{margin:0 0 .5em}.ol-activity>:last-child{margin-bottom:0}.ol-activity-ended{font-weight:600;color:var(--muted)}
.ol-fiche{container-type:inline-size}.ol-fiche-grid{display:flex;flex-direction:column;gap:calc(var(--space)*1.5)}.ol-fiche-body{min-width:0}.ol-fiche-body section{margin-bottom:calc(var(--space)*1.5)}.ol-fiche-body>:first-child{margin-top:0}.ol-fiche-body>:last-child{margin-bottom:0}.ol-fiche-body h2{font-size:1.25em;margin:0 0 .5em}.ol-fiche>.ol-events-category{margin:.5em 0 1.5em}.ol-fiche-grid:first-child{margin-top:var(--space)}
.ol-fiche-facts{padding:var(--ol-card-padding,calc(var(--space)*1.25));border:1px solid var(--border);border-radius:var(--ol-card-radius,var(--radius));background:var(--ol-card-bg,var(--surface));color:var(--ol-card-text,var(--text));overflow-wrap:anywhere}.ol-fiche-facts dl{display:flex;flex-direction:column;gap:.8em;margin:0}.ol-fiche-facts dt{font-size:.8em;text-transform:uppercase;letter-spacing:.04em;color:var(--muted)}.ol-fiche-facts dd{margin:0;font-weight:600}.ol-fiche-facts>a{margin-top:1em}
.ol-fiche-map{margin-top:calc(var(--space)*1.5)}.ol-fiche-map h2{font-size:1.25em;margin:0 0 .5em}.ol-fiche-map .ol-map-frame{aspect-ratio:4/3}
@container (min-width:40rem){.ol-fiche-grid{flex-direction:row-reverse;align-items:flex-start}.ol-fiche-body{flex:1}.ol-fiche-facts{flex:0 0 16rem}.ol-fiche-facts:only-child{flex:1}.ol-fiche-map .ol-map-frame{aspect-ratio:21/9}}
.ol-activity-compact>*{margin:0 0 .2em}.ol-activity-compact h3{font-size:1.05em}.ol-activity-compact>a{margin-inline-end:1em}
.ol-activity-banner{display:flex;flex-wrap:wrap;align-items:center;gap:var(--space) calc(var(--space)*1.5);padding:calc(var(--space)*1.25);border-radius:var(--ol-card-radius,var(--radius));background:var(--ol-card-bg,var(--surface));color:var(--ol-card-text,var(--text))}.ol-activity-banner>*{margin:0}.ol-activity-banner>.ol-date-badge{font-size:1.25em}.ol-activity-body{flex:1 1 14rem;min-width:0}.ol-activity-body>*{margin:0 0 .25em}.ol-activity-body>:last-child{margin-bottom:0}.ol-activity-actions{display:flex;flex-direction:column;align-items:flex-start;gap:.4em}
.ol-cal{container-type:inline-size}
.ol-cal-controls{display:none;justify-content:flex-end;gap:.5rem;margin:0 0 .5em}.js .ol-cal-controls{display:flex}.ol-cal-preview .ol-cal-controls,.js .ol-cal-preview .ol-cal-controls{display:none}
.ol-cal-controls button{font:inherit;line-height:1;min-width:2.5rem;height:2.5rem;background:transparent;color:inherit;border:1px solid currentColor;border-radius:var(--ol-button-radius,var(--radius));cursor:pointer}.ol-cal-controls button:disabled{opacity:.4;cursor:default}
.ol-cal-month{width:100%;table-layout:fixed;border-collapse:collapse}.ol-cal-month+.ol-cal-month{margin-top:var(--space)}.js .ol-cal-month:not(.is-current),.ol-cal-preview .ol-cal-month:not(.is-current){display:none}
.ol-cal-month caption{font-family:var(--font-heading);font-weight:var(--heading-weight);font-size:1.25em;text-transform:capitalize;text-align:start;padding-block-end:.4em}
.ol-cal-month :is(th,td){border:1px solid var(--border);padding:.3em;vertical-align:top;overflow-wrap:anywhere}.ol-cal-month th{text-align:center;font-size:.85em}.ol-cal-month td{height:5.5em;font-size:.85em}
.ol-cal-month td[aria-current]{box-shadow:inset 0 0 0 2px var(--primary)}.ol-cal-out{background:color-mix(in srgb,var(--text) 4%,transparent)}
.ol-cal-day{font-weight:600}.ol-cal-long{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
.ol-cal-month ul{list-style:none;margin:.2em 0 0;padding:0}.ol-cal-month li{margin-top:.25em;line-height:1.25}.ol-cal-time{font-weight:600}.ol-cal-month .ol-cal-none{display:none}
@container (max-width:34rem){
.ol-cal-month,.ol-cal-month :is(caption,tbody,tr,td){display:block}.ol-cal-month thead,.ol-cal-month td:not(.ol-cal-busy),.ol-cal-day{display:none}
.ol-cal-month td.ol-cal-busy{height:auto;border-width:0 0 1px;padding:.6em .3em;font-size:1em}
.ol-cal-month .ol-cal-none{display:block}.ol-cal-month .ol-cal-none td{display:block;height:auto;border:0;padding:.3em 0}
.ol-cal-long{position:static;width:auto;height:auto;clip-path:none;white-space:normal;display:block;font-weight:600;text-transform:capitalize}
}
.ol-video{margin:0}.ol-video figcaption{margin-top:.5em;font-size:.875em;color:var(--muted)}
.ol-video-frame{position:relative;width:100%;margin:0 auto;overflow:hidden;border-radius:var(--radius);background:#111}
.ol-video-frame>*{position:absolute;inset:0;width:100%;height:100%;border:0}
.ol-video-frame img{object-fit:cover}
.ol-video-play{display:grid;place-items:center;color:#fff;text-decoration:none}
.ol-video-play>*{grid-area:1/1}.ol-video-play img{width:100%;height:100%;max-width:none}
.ol-video-button{position:relative;display:flex;align-items:center;gap:.6em;padding:.8em 1.3em;border-radius:999px;background:#000c;font-weight:600}
.ol-video-button::before{content:"";border-block:.45em solid transparent;border-inline-start:.75em solid currentColor}
.ol-video-play:hover .ol-video-button{background:#000}
.ol-carousel-track{display:flex;overflow-x:auto;scroll-snap-type:x mandatory;scrollbar-width:none}
.ol-carousel-track::-webkit-scrollbar{display:none}
.ol-slide{flex:0 0 100%;min-width:0;scroll-snap-align:start;scroll-snap-stop:always}.ol-slide a{display:block}
.ol-carousel-controls{display:none;justify-content:center;align-items:center;gap:.75rem;margin-top:.75rem}
.js .ol-carousel-controls,.ol-carousel-preview .ol-carousel-controls{display:flex}
.ol-carousel-controls button{font:inherit;line-height:1;min-width:2.25rem;height:2.25rem;padding:0 .7em;background:transparent;color:inherit;border:1px solid currentColor;border-radius:var(--ol-button-radius,var(--radius));cursor:pointer}
.ol-carousel-controls .ol-carousel-dots{display:flex;flex-wrap:wrap;justify-content:center;min-width:0}
.ol-carousel-controls .ol-carousel-dots button{display:grid;place-items:center;min-width:1.5rem;width:1.5rem;height:1.5rem;padding:0;border:0}
.ol-carousel-dots button::before{content:"";width:.6rem;height:.6rem;border-radius:50%;border:1px solid currentColor}
.ol-carousel-dots button[aria-current]::before{background:currentColor}
.ol-share,.ol-share ul{display:flex;flex-wrap:wrap;align-items:center;gap:.5rem .75rem}
.ol-share ul{list-style:none;margin:0;padding:0}
.ol-share-center,.ol-share-center ul{justify-content:center}.ol-share-right,.ol-share-right ul{justify-content:flex-end}
.ol-share-heading{font-weight:600}
.ol-share a,.ol-share button{display:grid;place-items:center;width:2.5rem;height:2.5rem;padding:0;color:inherit;background:transparent;border:1px solid currentColor;border-radius:50%;cursor:pointer}
.ol-share svg{width:1.15rem;height:1.15rem}
.ol-share a:hover,.ol-share button:hover{background:var(--primary);border-color:var(--primary);color:var(--on-primary)}
.ol-share-copy{display:none;align-items:center;gap:.5em}.js .ol-share-copy,.ol-share-preview{display:flex}
@media (max-width:1023px){.ol-cards{grid-template-columns:repeat(min(var(--cols,3),2),minmax(0,1fr))}}
@media (max-width:639px){
.ol-cards:not(.ol-gallery){grid-template-columns:minmax(0,1fr)}${stacked('')}
}
@media (max-width:1023px){${stacked(':where(.ol-collapse-tablet)')}
}${stacked(':where(.ol-collapse-always)')}
/* Présentations et habillage des sous-menus : un menu replié retombe sur la liste dépliée. */
@media (min-width:640px){${presentations(':where(:not(.ol-collapse-tablet,.ol-collapse-always))')}
}
@media (min-width:1024px){${presentations(':where(.ol-collapse-tablet)')}
}
@media (prefers-reduced-motion:reduce){html{scroll-behavior:auto}*{transition:none!important;animation:none!important}}
`;
