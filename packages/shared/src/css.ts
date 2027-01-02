import { compactRows, effectivePlacements } from './grid';
import { grids } from './tabs';
import type { Box, Device, Layout, ResponsiveStyle, Style } from './schema/layout';
import { FONTS, type FontKey, type Tokens } from './schema/documents';
import { PART_KEYS } from './parts';
import { PART_RULES } from './partRules';

export const MEDIA: Record<Exclude<Device, 'desktop'>, string> = {
  tablet: '@media (max-width: 1023px)',
  mobile: '@media (max-width: 639px)',
};

/** Plages sans recouvrement : masquer sur un écran ne touche pas les plus petits. */
const ONLY: Record<Device, string> = {
  desktop: '@media (min-width: 1024px)',
  tablet: '@media (min-width: 640px) and (max-width: 1023px)',
  mobile: MEDIA.mobile,
};

/** L'élément modifiable de l'éditeur porte `attribute` : il reste visible pour être réglé. */
const hiddenCss = (selector: string, attribute: string, hideOn: Device[] = []) =>
  hideOn.map((device) => `${ONLY[device]}{${selector}:not([${attribute}]){display:none!important}}\n`).join('');

const SIMPLE: [keyof Style, string][] = [
  ['width', 'width'], ['maxWidth', 'max-width'], ['minHeight', 'min-height'], ['maxHeight', 'max-height'], ['gap', '--gap'],
  ['textAlign', 'text-align'], ['justifySelf', 'justify-self'], ['alignSelf', 'align-self'], ['color', 'color'],
  ['background', 'background'], ['fontSize', 'font-size'], ['borderColor', 'border-color'], ['borderRadius', 'border-radius'], ['boxShadow', 'box-shadow'],
];

function box(name: string, b?: Box): string {
  if (!b) return '';
  return (['top', 'right', 'bottom', 'left'] as const).map((s) => (b[s] ? `${name}-${s}:${b[s]};` : '')).join('');
}

export function styleToCss(style?: Style): string {
  if (!style) return '';
  let out = box('margin', style.margin) + box('padding', style.padding);
  for (const [key, prop] of SIMPLE) if (style[key]) out += `${prop}:${style[key] as string};`;
  // La couleur choisie pour un bloc l'emporte sur la couleur des titres du thème.
  if (style.color) out += `--ol-heading-color:${style.color};`;
  if (style.borderWidth) out += `border-width:${style.borderWidth};border-style:solid;`;
  if (style.maxHeight) out += 'overflow:auto;';
  if (style.backgroundImage) out += `background-image:url("${style.backgroundImage}");background-size:cover;background-position:center;`;
  return out;
}

function responsive(selector: string, style: ResponsiveStyle): string {
  let out = '';
  const d = styleToCss(style.desktop);
  if (d) out += `${selector}{${d}}\n`;
  for (const device of ['tablet', 'mobile'] as const) {
    const css = styleToCss(style[device]);
    if (css) out += `${MEDIA[device]}{${selector}{${css}}}\n`;
  }
  return out;
}

/** Renvoie un message si le CSS ne peut pas être inséré sans déborder de sa portée. */
export function cssProblem(css: string): string | null {
  let depth = 0;
  for (let i = 0; i < css.length; i++) {
    const c = css[i];
    if (c === '\\') i++;
    else if (c === '/' && css[i + 1] === '*') {
      const end = css.indexOf('*/', i + 2);
      if (end < 0) return 'Commentaire non fermé';
      i = end + 1;
    } else if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < css.length && css[j] !== c) {
        if (css[j] === '\n') return 'Guillemet non fermé';
        j += css[j] === '\\' ? 2 : 1;
      }
      if (j >= css.length) return 'Guillemet non fermé';
      i = j;
    } else if (c === '{') depth++;
    else if (c === '}' && --depth < 0) return 'Accolade fermante en trop';
  }
  return depth > 0 ? 'Accolade non fermée' : null;
}

/** CSS libre prêt pour une balise <style>; ignoré s'il est mal formé. */
export function safeCss(css: string): string {
  if (!css.trim()) return '';
  const problem = cssProblem(css);
  return problem ? `/* CSS ignoré : ${problem} */\n` : css.replace(/<\/(?=style)/gi, '<\\/') + '\n';
}

/** CSS d'une mise en page. `keepRows` conserve les rangées vides, utiles à l'éditeur. */
export function layoutCss(layout: Layout, keepRows = false): string {
  let out = '';
  for (const s of layout.sections) {
    out += responsive(`.s-${s.id}`, s.style) + hiddenCss(`.s-${s.id}`, 'data-section', s.hideOn);
    // Chaque onglet a sa propre grille : ses rangées se comptent à part.
    for (const blocks of grids(s.blocks)) {
      for (const device of ['desktop', 'tablet', 'mobile'] as const) {
        // La tablette suit l'ordinateur, sauf disposition propre ou blocs masqués différents.
        if (device === 'tablet' && !blocks.some((b) => b.layout.tablet || b.hideOn?.includes('tablet') !== b.hideOn?.includes('desktop'))) continue;
        const raw = effectivePlacements(blocks, device);
        // Sur le site, un bloc masqué ne laisse pas de rangée vide.
        if (!keepRows) for (const b of blocks) if (b.hideOn?.includes(device)) raw.delete(b.id);
        const placements = keepRows ? raw : compactRows(raw);
        let rules = '';
        for (const [id, p] of placements) rules += `.b-${id}{grid-column:${p.col}/span ${p.span};grid-row:${p.row}/span ${p.rowSpan}}\n`;
        if (rules) out += device === 'desktop' ? rules : `${MEDIA[device]}{\n${rules}}\n`;
      }
    }
    for (const b of s.blocks) {
      out += responsive(`.b-${b.id}`, b.style) + hiddenCss(`.b-${b.id}`, 'data-block', b.hideOn);
      const css = safeCss(b.css);
      if (css) out += `.b-${b.id}{\n${css}}\n`;
      // Les blocs d'un modèle gardent toujours des rangées compactes : on ne les place pas ici.
      if (b.inner) out += layoutCss(b.inner);
    }
  }
  return out;
}

export function fontFaces(keys: FontKey[]): string {
  return [...new Set(keys)]
    .filter((k) => k !== 'systeme')
    .flatMap((k) =>
      (['latin-ext', 'latin'] as const).map((subset) => {
        const family = FONTS[k].stack.split(',')[0];
        const range =
          subset === 'latin'
            ? 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+FEFF,U+FFFD'
            : 'U+0100-0130,U+0132-0151,U+0154-02BA,U+1E00-1E9F,U+1EF2-1EFF,U+20A0-20AB,U+20AD-20C0';
        return `@font-face{font-family:${family};font-weight:100 900;font-display:swap;src:url(/assets/fonts/${k}-${subset}.woff2) format("woff2");unicode-range:${range}}`;
      }),
    )
    .join('\n');
}

/** Variables des seuls réglages choisis. Les thèmes enregistrés auparavant n'ont pas de `parts`. */
function partsCss(t: Tokens): string {
  const parts = t.parts ?? {};
  let out = PART_KEYS.map((key) => (parts[key] ? `--ol-${key}:${parts[key]};` : '')).join('');
  if (parts['header-position'] === 'sticky') {
    // Le plan n'est posé qu'ici : un thème qui positionne l'en-tête garde son empilement habituel.
    out += '--ol-header-z:40;';
    // Un en-tête fixe et transparent laisserait voir le contenu qui défile dessous.
    if (!parts['header-bg']) out += '--ol-header-bg:var(--bg);';
  }
  return out;
}

/**
 * CSS d'un thème : réglages généraux, styles communs (`base`) puis CSS du site. Les réglages de
 * composants choisis ont la priorité sur ces trois parties; seul `!important` leur résiste.
 * Les styles des blocs et des pages, placés hors couche, restent au-dessus de l'ensemble.
 */
export function themeCss(t: Tokens, base: string, css: string): string {
  const site = [tokensCss(t), base, safeCss(css)].join('\n');
  const rules = PART_KEYS.filter((key) => t.parts?.[key]).flatMap((key) => PART_RULES[key]);
  // Sans réglage choisi, le CSS reste tel quel, sans couches.
  if (!rules.length) return site;
  return `@layer ol-site{\n${site}}\n@layer ol-parts{\n:root{${partsCss(t)}}\n${rules.map(([selector, declarations]) => `${selector}{${declarations}}`).join('\n')}\n}`;
}

export function tokensCss(t: Tokens): string {
  const c = t.colors;
  const size = (n: number) => `${Number((t.scale ** n).toFixed(3))}rem`;
  return `${fontFaces([t.fontHeading, t.fontBody])}
:root{--bg:${c.background};--surface:${c.surface};--text:${c.text};--muted:${c.muted};--primary:${c.primary};--on-primary:${c.onPrimary};--accent:${c.accent};--border:${c.border};--font-heading:${FONTS[t.fontHeading].stack};--font-body:${FONTS[t.fontBody].stack};--heading-weight:${t.headingWeight};--base:${t.baseSize};--lh:${t.lineHeight};--radius:${t.radius};--space:${t.space};--container:${t.containerWidth};--h1:${size(5)};--h2:${size(3.5)};--h3:${size(2)};--h4:${size(1)};${partsCss(t)}}
`;
}
