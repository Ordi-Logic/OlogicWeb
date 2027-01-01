import { describe, expect, it } from 'vitest';
import { compactRows, cssProblem, effectivePlacements, isSafeHref, layoutCss, overlaps, resolveCollisions, safeCss, slugify, zBlock, zCss, zForm, zLayout, validateSubmission, zSlug, themeCss, tokensCss, zTokens, type Placement, type Tokens } from '@ologic/shared';

const p = (col: number, span: number, row: number, rowSpan = 1): Placement => ({ col, span, row, rowSpan });
const block = (id: string, desktop: Placement, extra = {}) => zBlock.parse({ id, type: 'title', layout: { desktop }, ...extra });

describe('grille', () => {
  it('pousse les blocs recouverts sans toucher les autres', () => {
    const out = resolveCollisions(new Map([['a', p(1, 6, 1)], ['b', p(1, 6, 2)], ['c', p(7, 6, 1)], ['x', p(1, 6, 1)]]), 'x');
    expect(out.get('x')).toEqual(p(1, 6, 1));
    expect(out.get('a')!.row).toBe(2);
    expect(out.get('b')!.row).toBe(3);
    expect(out.get('c')!.row).toBe(1);
  });
  it('ne laisse aucun recouvrement', () => {
    const all = new Map(Array.from({ length: 20 }, (_, i) => [`b${i}`, p(1 + (i * 5) % 8, 5, 1 + (i % 4), 1 + (i % 3))] as const));
    const out = [...resolveCollisions(all, 'b7').values()];
    out.forEach((a, i) => out.slice(i + 1).forEach((b) => expect(overlaps(a, b)).toBe(false)));
  });
  it('empile sur mobile dans l’ordre de lecture', () => {
    const out = effectivePlacements([block('b', p(7, 6, 1)), block('a', p(1, 6, 1)), block('c', p(1, 12, 2))], 'mobile');
    expect(['a', 'b', 'c'].map((id) => out.get(id)!.row)).toEqual([1, 2, 3]);
  });
  it('retire les rangées vides', () => {
    expect([...compactRows(new Map([['a', p(1, 6, 2, 2)], ['b', p(1, 6, 9)]])).values()].map((x) => x.row)).toEqual([1, 3]);
  });
});

describe('CSS', () => {
  it('refuse les valeurs qui débordent de leur déclaration', () => {
    for (const bad of ['red;}body{display:none', 'url(//x)', '</style>', 'a\\b']) expect(zCss.safeParse(bad).success).toBe(false);
    for (const good of ['12px', 'var(--primary)', 'calc(100% - 2rem)', 'rgb(0 0 0 / 50%)']) expect(zCss.safeParse(good).success).toBe(true);
  });
  it('détecte le CSS mal formé', () => {
    expect(cssProblem('a{b:c}')).toBeNull();
    expect(cssProblem('a::before{content:"}"} /* } */')).toBeNull();
    for (const bad of ['a{', '}', 'a{content:"x', '/* x']) expect(cssProblem(bad)).not.toBeNull();
    expect(safeCss('} body{display:none}')).toContain('CSS ignoré');
    expect(safeCss('a{content:"</style><script>"}')).not.toContain('</style');
  });
  it('génère position, styles par écran et CSS du bloc', () => {
    const css = layoutCss(zLayout.parse({ sections: [{ id: 's1', blocks: [{ id: 'b1', type: 'title', layout: { desktop: p(3, 4, 1) }, style: { desktop: { margin: { top: '20px' } }, mobile: { padding: { left: '4px' } } }, css: 'a{color:red}' }] }] }));
    expect(css).toContain('.b-b1{grid-column:3/span 4;grid-row:1/span 1}');
    expect(css).toContain('.b-b1{margin-top:20px;}');
    expect(css).toContain('@media (max-width: 639px){.b-b1{padding-left:4px;}}');
    expect(css).toContain('.b-b1{\na{color:red}\n}');
  });
});

describe('validation', () => {
  it('liens', () => {
    for (const bad of ['javascript:alert(1)', '//evil.com', 'data:text/html,x', 'java\nscript:x']) expect(isSafeHref(bad)).toBe(false);
    for (const good of ['/a', '#b', 'https://x.ca', 'mailto:a@b.ca', '']) expect(isSafeHref(good)).toBe(true);
  });
  it('adresses de page', () => {
    expect(slugify('  Été à Québec! ')).toBe('ete-a-quebec');
    expect(zSlug.safeParse('admin/x').success).toBe(false);
    expect(zSlug.safeParse('services/web').success).toBe(true);
  });
  it('refuse un bloc hors grille et les identifiants en double', () => {
    expect(zBlock.safeParse({ id: 'a', type: 'title', layout: { desktop: p(8, 6, 1) } }).success).toBe(false);
    expect(zLayout.safeParse({ sections: [{ id: 'a' }, { id: 'a' }] }).success).toBe(false);
  });
  it('réponses de formulaire', () => {
    const form = zForm.parse({ _id: 'f', name: 'F', fields: [
      { id: '1', name: 'courriel', type: 'email', label: 'Courriel', required: true },
      { id: '2', name: 'choix', type: 'select', label: 'Choix', options: ['A'] },
      { id: '3', name: 'ok', type: 'checkbox', label: 'OK', required: true },
    ] });
    expect(validateSubmission(form, { courriel: 'x', choix: 'B' }).errors).toMatchObject({ courriel: expect.any(String), choix: expect.any(String), ok: expect.any(String) });
    expect(validateSubmission(form, { courriel: 'a@b.ca', ok: 'on', intrus: 1 })).toMatchObject({ ok: true, values: { courriel: 'a@b.ca', choix: '', ok: true } });
  });
});

describe('thème', () => {
  it('n’émet que les réglages de composants choisis', () => {
    const css = tokensCss(zTokens.parse({ parts: { 'field-radius': '999px', h1: '40px' } }));
    expect(css).toContain('--ol-field-radius:999px;');
    expect(css).toContain('--ol-h1:40px;');
    expect(css).not.toContain('--ol-button');
  });
  it('accepte un thème enregistré avant les réglages de composants', () => {
    const old: Partial<Tokens> = zTokens.parse({});
    delete old.parts;
    expect(tokensCss(old as Tokens)).not.toContain('--ol-');
  });
  it('place les réglages choisis au-dessus du CSS du site', () => {
    const css = themeCss(zTokens.parse({ parts: { 'card-radius': '0' } }), '', '.ol-card{border-radius:8px}');
    expect(css.indexOf('@layer ol-parts')).toBeGreaterThan(css.indexOf('border-radius:8px'));
    expect(css).toContain('.ol-card{border-radius:var(--ol-card-radius)}');
    expect(themeCss(zTokens.parse({}), '', '.ol-card{}')).not.toContain('@layer');
  });
  it('donne un fond à un en-tête fixe', () => {
    expect(tokensCss(zTokens.parse({ parts: { 'header-position': 'sticky' } }))).toContain('--ol-header-bg:var(--bg);');
  });
  it('refuse un réglage inconnu ou une valeur dangereuse', () => {
    expect(zTokens.safeParse({ parts: { inconnu: '1px' } }).success).toBe(false);
    expect(zTokens.safeParse({ parts: { 'field-bg': 'red;}body{display:none' } }).success).toBe(false);
  });
});

describe('masquage selon l’écran', () => {
  const sections = (extra = {}) => zLayout.parse({ sections: [{ id: 's', blocks: [block('a', p(1, 12, 1), { hideOn: ['desktop'] }), block('b', p(1, 12, 2))], ...extra }] });
  const ordinateur = '@media (min-width: 1024px)';

  it('masque sur le site sans laisser de rangée vide, mais pas dans l’éditeur', () => {
    const site = layoutCss(sections());
    expect(site).toContain(`${ordinateur}{.b-a:not([data-block]){display:none!important}}`);
    expect(site).toContain('.b-b{grid-column:1/span 12;grid-row:1/span 1}');
    // La tablette montre de nouveau le premier bloc, à sa place.
    expect(site).toContain('@media (max-width: 1023px){\n.b-a{grid-column:1/span 12;grid-row:1/span 1}\n.b-b{grid-column:1/span 12;grid-row:2/span 1}');
    expect(layoutCss(sections(), true)).toContain('.b-b{grid-column:1/span 12;grid-row:2/span 1}');
  });
  it('masque une section entière et garde le réglage à l’enregistrement', () => {
    const layout = sections({ hideOn: ['mobile'] });
    expect(layout.sections[0].hideOn).toEqual(['mobile']);
    expect(layout.sections[0].blocks[0].hideOn).toEqual(['desktop']);
    expect(layoutCss(layout)).toContain('@media (max-width: 639px){.s-s:not([data-section]){display:none!important}}');
  });
});
