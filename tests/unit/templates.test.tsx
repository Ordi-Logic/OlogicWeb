import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { collectHeadings, expandLayout, formatDateValue, imageSlots, LayoutView, templateProps, type RenderContext } from '@ologic/blocks';
import { allBlocks, DATE_FORMATS, layoutCss, zBlockTemplate, zLayout, type BlockTemplate } from '@ologic/shared';

const at = (row: number) => ({ desktop: { col: 1, span: 12, row, rowSpan: 1 } });
const template = zBlockTemplate.parse({
  _id: 'atelier',
  name: 'Atelier',
  fields: [
    { key: 'date', label: 'Date', type: 'date' },
    { key: 'heure', label: 'Heure', type: 'time', default: '19:00' },
    { key: 'lieu', label: 'Lieu', type: 'textarea' },
  ],
  layout: {
    sections: [{ id: 's1', blocks: [
      { id: 't', type: 'title', props: { text: 'Atelier du {{date}}' }, layout: at(1) },
      { id: 'p', type: 'paragraph', props: { html: '<p>À {{heure}}, {{lieu}} ({{site}})</p>' }, style: { desktop: { color: 'red' } }, layout: at(2) },
    ] }],
  },
  css: 'h2{color:blue}',
});
const ctx: RenderContext = { mode: 'public', siteName: 'Site', language: 'fr', lang: 'fr', base: '', pages: [], menus: [], forms: [], posts: [], categories: [], viewer: null, canRegister: false, canSubscribe: false, canReset: false, headings: [], vars: { site: 'Mon site', date: 'aujourd’hui' }, data: {}, path: '/', today: '2026-06-15', url: '', title: 'Site', pageNumber: 1, formSent: '', formError: '' };
const page = (...ids: { id: string; props: Record<string, unknown> }[]) => zLayout.parse({ sections: [{ id: 'page', blocks: ids.map((b, i) => ({ ...b, type: 'modele', layout: at(i + 1) })) }] });
const expand = (props: Record<string, unknown>, templates: BlockTemplate[] = [template]) => expandLayout(page({ id: 'x', props }), templates, 'fr');
const html = (props: Record<string, unknown>, templates?: BlockTemplate[]) => renderToStaticMarkup(<LayoutView layout={expand(props, templates)} ctx={ctx} />);

describe('format des dates', () => {
  it('suit le choix du modèle, sans changer de jour', () => {
    const shown = DATE_FORMATS.map((f) => formatDateValue('2026-12-31', f, 'fr'));
    expect(shown).toEqual(['jeudi 31 décembre 2026', '31 décembre 2026', '31 déc. 2026', 'jeudi 31 décembre', '31 décembre', '31/12/2026', '2026-12-31']);
    expect(formatDateValue('à venir', 'numeric', 'fr')).toBe('à venir');
  });
  it('garde l’affichage au long pour un champ qui n’en a pas choisi', () => {
    expect(template.fields[0]!.format).toBe('full');
    expect(formatDateValue('2026-12-31', undefined, 'fr')).toBe('jeudi 31 décembre 2026');
    const numeric = { ...template, fields: template.fields.map((f) => ({ ...f, format: 'numeric' as const })) };
    expect(html(templateProps(numeric, { date: '2027-01-05' }), [numeric])).toContain('Atelier du 05/01/2027');
  });
});

describe('blocs modèles', () => {
  it('remplit les champs, sans décaler la date, et laisse les variables du site', () => {
    const out = html(templateProps(template, { date: '2027-01-05', lieu: 'Salle <1>\nÉtage 2' }));
    // Le champ « date » prime sur la variable du même nom.
    expect(out).toContain('Atelier du mardi 5 janvier 2027');
    expect(out).toContain('À 19:00, Salle &lt;1&gt;<br>Étage 2 (Mon site)');
    expect(out).not.toContain('aujourd');
  });
  it('vide un champ non rempli et garde tel quel ce qui n’est pas une date', () => {
    expect(html(templateProps(template, {}))).toContain('Atelier du </');
    expect(html(templateProps(template, { date: 'bientôt' }))).toContain('Atelier du bientôt');
  });
  it('distingue les identifiants et le CSS de deux insertions', () => {
    const layout = expandLayout(page({ id: 'x', props: templateProps(template, {}) }, { id: 'y', props: templateProps(template, {}) }), [template], 'fr');
    const ids = allBlocks(layout).map((b) => b.id);
    expect(ids).toEqual(['x', 'x-t', 'x-p', 'y', 'y-t', 'y-p']);
    const css = layoutCss(layout);
    expect(css).toContain('.b-x-p{color:red;');
    expect(css).toContain('.b-y{\nh2{color:blue}');
    expect(collectHeadings(layout, {}, ctx.vars).map((h) => h.anchor)).toEqual(['atelier-du', 'atelier-du-2']);
  });
  it('suit le modèle, ou garde la copie faite à l’insertion', () => {
    const followed = templateProps(template, { date: '2027-01-05' });
    const frozen = templateProps({ ...template, sync: false }, { date: '2027-01-05' });
    const changed = structuredClone(template);
    changed.layout.sections[0].blocks[0].props.text = 'Rencontre du {{date}}';
    expect(followed.frozen).toBeNull();
    expect(html(followed, [changed])).toContain('Rencontre du mardi');
    expect(html(frozen, [changed])).toContain('Atelier du mardi');
    expect(html(frozen, [])).toContain('Atelier du mardi');
    expect(html(followed, [])).not.toContain('Atelier');
  });
  it('ne change pas une mise en page sans bloc modèle', () => {
    const layout = zLayout.parse({ sections: [{ id: 's', blocks: [] }] });
    expect(expandLayout(layout, [template])).toBe(layout);
  });
  it('remplace l’image attachée à un champ, et garde celle du modèle sans choix', () => {
    const model = zBlockTemplate.parse({
      ...template,
      fields: [{ key: 'photo', label: 'Photo', type: 'image', target: 'i/images.0.src' }],
      layout: { sections: [{ id: 's', blocks: [{ id: 'i', type: 'image', props: { images: [{ src: '/media/a/modele.jpg', alt: 'Salle' }] }, layout: at(1) }] }] },
    });
    const out = (photo: string) => html(templateProps(model, { photo }), [model]);
    expect(out('/media/b/choisie.jpg')).toContain('src="/media/b/choisie.jpg');
    expect(out('/media/b/choisie.jpg')).toContain('alt="Salle"');
    expect(out('')).toContain('/media/a/modele.jpg');
    expect(out('javascript:alert(1)')).toContain('/media/a/modele.jpg');
    expect(imageSlots(model.layout)).toEqual([{ target: 'i/images.0.src', src: '/media/a/modele.jpg', label: '1. Images : modele.jpg' }]);
  });
  it('affiche un modèle enregistré avant les champs image, sans `target`', () => {
    const old = { ...template, fields: template.fields.map((f) => ({ ...f, target: undefined })) } as unknown as BlockTemplate;
    expect(html(templateProps(old, { lieu: 'Salle A' }), [old])).toContain('Salle A');
  });
  it('refuse un modèle dans un modèle', () => {
    expect(() => zBlockTemplate.parse({ ...template, layout: page({ id: 'x', props: {} }) })).toThrow();
  });
});
