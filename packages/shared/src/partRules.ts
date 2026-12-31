import type { PartKey } from './parts';

/**
 * Règles qui donnent à un réglage choisi la priorité sur le CSS du thème. Elles sont placées dans une
 * couche CSS supérieure, où elles l'emportent quelle que soit la précision des sélecteurs du thème.
 * Comme elles l'emportent aussi sur BASE_CSS, chaque sélecteur doit rester limité à sa cible et
 * reprendre les exceptions de BASE_CSS. Les valeurs passent par les variables `--ol-…`, pour que la
 * couleur choisie sur un bloc continue de s'appliquer.
 */
type Rule = [selector: string, declarations: string];

const FIELD = '.ol-field input:not([type=checkbox],[type=radio]),.ol-field textarea,.ol-field select,.ol-search input,.ol-table-tools input,.ol-table-tools select';
const LABEL = '.ol-field>label:not(.ol-check),.ol-field legend,.ol-table-tools label';
const BUTTONS = '.ol-button,.ol-menu-toggle,.ol-table-pager button,.ol-carousel-controls>button';
const HEADINGS = 'h1,h2,h3,h4';
const CARD_HEADINGS = '.ol-card :is(h2,h3,h4)';
const LINK = 'a:not([class]):not(nav a,h1 a,h2 a,h3 a,h4 a,.ol-footer a,.ol-account a,.ol-share a)';
const MENU = '.ol-menu>nav>ul>li>a,.ol-menu>nav>ul>li>span,.ol-menu>nav>ul>li>.ol-menu-item>:first-child';
const CHECKS = '.ol-field input';
const FOCUS = '.ol-field :focus-visible,.ol-table-tools :focus-visible';

const one = (selector: string, declarations: string): Rule[] => [[selector, declarations]];
const headingSize = (n: 1 | 2): Rule => [`h${n}`, `font-size:clamp(min(${n === 1 ? '1.9rem' : '1.5rem'},var(--ol-h${n})),${n === 1 ? 7 : 5}vw,var(--ol-h${n}))`];

export const PART_RULES: Record<PartKey, Rule[]> = {
  'field-bg': one(FIELD, 'background:var(--ol-field-bg)'),
  'field-text': one(FIELD, 'color:var(--ol-field-text)'),
  'field-border-color': one(FIELD, 'border-color:var(--ol-field-border-color)'),
  'field-border-width': one(FIELD, 'border-style:solid;border-width:var(--ol-field-border-width)'),
  'field-radius': [[FIELD, 'border-radius:var(--ol-field-radius)'], ['.ol-field textarea', 'border-radius:min(var(--ol-field-radius),max(var(--radius),18px))']],
  'field-padding': one(FIELD, 'padding:var(--ol-field-padding)'),
  'field-size': one(FIELD, 'font-size:var(--ol-field-size)'),
  'label-size': one(LABEL, 'font-size:var(--ol-label-size)'),
  'label-weight': one(LABEL, 'font-weight:var(--ol-label-weight)'),
  'label-transform': one(LABEL, 'text-transform:var(--ol-label-transform)'),
  'label-color': one(LABEL, 'color:var(--ol-label-color)'),
  'field-focus': one(FOCUS, 'outline-color:var(--ol-field-focus)'),
  'check-color': one(CHECKS, 'accent-color:var(--ol-check-color)'),
  'form-gap': [['.ol-form,.ol-member', 'gap:var(--ol-form-gap)'], ['.ol-field-half', 'flex-basis:calc(50% - var(--ol-form-gap))']],
  'submit-width': one('.ol-form>.ol-button,.ol-member>.ol-button', 'width:var(--ol-submit-width)'),

  'button-radius': one(BUTTONS, 'border-radius:var(--ol-button-radius)'),
  'button-border-width': one('.ol-button', 'border-style:solid;border-width:var(--ol-button-border-width)'),
  'button-padding': one('.ol-button', 'padding:var(--ol-button-padding)'),
  'button-size': one('.ol-button', 'font-size:var(--ol-button-size)'),
  'button-weight': one('.ol-button', 'font-weight:var(--ol-button-weight)'),
  'button-transform': one('.ol-button', 'text-transform:var(--ol-button-transform)'),
  'button-bg': [
    ['.ol-button', 'border-color:var(--ol-button-bg)'],
    ['.ol-button-solid', 'background:var(--ol-button-bg)'],
    ['.ol-button-outline', 'color:var(--ol-button-bg)'],
    ['.ol-hero-image .ol-button-outline', 'color:#fff;border-color:#fff'],
  ],
  'button-text': one('.ol-button-solid', 'color:var(--ol-button-text)'),
  'button-hover': one('.ol-button:hover', 'filter:var(--ol-button-hover)'),
  'button-shadow': one('.ol-button,.ol-button:hover', 'box-shadow:var(--ol-button-shadow)'),

  'card-bg': [['.ol-card', 'background:var(--ol-card-bg)'], ['.ol-cards-outline .ol-card', 'background:transparent']],
  'card-text': [['.ol-card', 'color:var(--ol-card-text)'], [CARD_HEADINGS, 'color:var(--ol-card-text)']],
  'card-border-color': one('.ol-card,.ol-card:hover', 'border-color:var(--ol-card-border-color)'),
  'card-border-width': one('.ol-card', 'border-style:solid;border-width:var(--ol-card-border-width)'),
  'card-radius': one('.ol-card', 'border-radius:var(--ol-card-radius)'),
  'card-shadow': [['.ol-card', 'box-shadow:var(--ol-card-shadow)'], ['.ol-card:hover', 'box-shadow:var(--ol-card-hover-shadow,var(--ol-card-shadow))']],
  'card-hover-shadow': one('.ol-card:hover', 'box-shadow:var(--ol-card-hover-shadow)'),
  'card-padding': one('.ol-card-body', 'padding:var(--ol-card-padding)'),
  'th-bg': one('th', 'background:var(--ol-th-bg)'),
  'th-text': one('th', 'color:var(--ol-th-text)'),
  'accordion-line': one('.ol-accordion details,.ol-accordion details:first-child', 'border-color:var(--ol-accordion-line)'),

  h1: [headingSize(1)],
  h2: [headingSize(2), ['.ol-results h2', 'font-size:1.25em']],
  h3: one('h3', 'font-size:var(--ol-h3)'),
  h4: one('h4', 'font-size:var(--ol-h4)'),
  'heading-color': [
    [HEADINGS, 'color:var(--ol-heading-color)'],
    [CARD_HEADINGS, 'color:var(--ol-card-text,var(--ol-heading-color))'],
    ['.ol-site-header :is(h1,h2,h3,h4)', 'color:var(--ol-header-text,var(--ol-heading-color))'],
    ['.ol-site-footer :is(h1,h2,h3,h4)', 'color:var(--ol-footer-text,var(--ol-heading-color))'],
    ['.ol-sidebar :is(h1,h2,h3,h4)', 'color:var(--ol-sidebar-text,var(--ol-heading-color))'],
    ['.ol-b :is(h1,h2,h3,h4) a,.ol-hero-image :is(h1,h2,h3,h4)', 'color:inherit'],
  ],
  'heading-transform': one(HEADINGS, 'text-transform:var(--ol-heading-transform)'),
  'heading-spacing': one(HEADINGS, 'letter-spacing:var(--ol-heading-spacing)'),
  'link-color': [[LINK, 'color:var(--ol-link-color)'], [`${LINK}:where(:hover)`, 'color:var(--ol-link-hover,var(--ol-link-color))']],
  'link-decoration': one(LINK, 'text-decoration-line:var(--ol-link-decoration)'),
  'link-hover': one(`${LINK}:where(:hover)`, 'color:var(--ol-link-hover)'),

  'header-bg': one('.ol-site-header', 'background:var(--ol-header-bg)'),
  'header-text': [['.ol-site-header', 'color:var(--ol-header-text)'], ['.ol-site-header :is(h1,h2,h3,h4)', 'color:var(--ol-header-text)']],
  'header-position': one('.ol-site-header', 'position:var(--ol-header-position);top:0;z-index:var(--ol-header-z)'),
  'header-border': one('.ol-site-header', 'border-bottom:var(--ol-header-border) solid var(--border)'),
  'menu-size': one(MENU, 'font-size:var(--ol-menu-size)'),
  'menu-weight': one(MENU, 'font-weight:var(--ol-menu-weight)'),
  'menu-transform': one(MENU, 'text-transform:var(--ol-menu-transform)'),
  'menu-hover': one('.ol-menu nav a:hover,.ol-menu nav a[aria-current]', 'color:var(--ol-menu-hover)'),
  'sidebar-bg': one('.ol-sidebar', 'background:var(--ol-sidebar-bg)'),
  'sidebar-text': [['.ol-sidebar', 'color:var(--ol-sidebar-text)'], ['.ol-sidebar :is(h1,h2,h3,h4)', 'color:var(--ol-sidebar-text)']],
  'footer-bg': one('.ol-site-footer', 'background:var(--ol-footer-bg)'),
  'footer-text': [['.ol-site-footer', 'color:var(--ol-footer-text)'], ['.ol-site-footer :is(h1,h2,h3,h4)', 'color:var(--ol-footer-text)']],
};
