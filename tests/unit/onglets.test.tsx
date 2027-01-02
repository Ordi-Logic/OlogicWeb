import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { collectHeadings, currentLayout, expandLayout, LayoutView, type RenderContext } from '@ologic/blocks';
import { dropOrphans, layoutCss, zLayout, type Block, type BlockTemplate, type Layout, type Parent } from '@ologic/shared';
import { buildLayout, describeLayout } from '../../apps/server/src/ai/layout';
import { publicLayout } from '../../apps/server/src/render/visibility';
import { cloneContent } from '../../apps/server/src/templates';

const ctx: RenderContext = { mode: 'public', siteName: 'Site', language: 'fr', lang: 'fr', base: '', pages: [], menus: [], forms: [], posts: [], categories: [], viewer: null, canRegister: false, canSubscribe: false, canReset: false, headings: [], vars: {}, data: {}, path: '/', today: '2026-06-15', url: '', title: 'Site', pageNumber: 1, formSent: '', formError: '' };

const block = (id: string, type: string, row: number, props: object = {}, parent?: Parent, extra: object = {}) => ({ id, type, props, ...(parent && { parent }), ...extra, layout: { desktop: { col: 1, span: 12, row, rowSpan: 1 } } });
const tabs = [{ id: 't1', label: 'Un' }, { id: 't2', label: 'Deux' }];
const one = { id: 'o', tab: 't1' };
const two = { id: 'o', tab: 't2' };
const layout = (...blocks: object[]) => zLayout.parse({ sections: [{ id: 's', blocks }] }) as Layout;
const page = layout(
  block('apres', 'title', 2, { text: 'Après', level: 2 }),
  block('o', 'tabs', 1, { tabs }),
  block('b', 'title', 1, { text: 'Second', level: 2 }, two),
  block('a', 'title', 1, { text: 'Premier', level: 2 }, one),
);
const ids = (l: Layout) => l.sections.flatMap((s) => s.blocks.map((b) => b.id));

describe('bloc Onglets', () => {
  it('affiche chaque bloc dans son onglet, le premier ouvert', () => {
    const out = renderToStaticMarkup(<LayoutView layout={page} ctx={ctx} />);
    expect(out).toContain('aria-selected="true" tabindex="0" data-tab="t1">Un</button>');
    const [first, second] = out.split('id="panel-o-t2"');
    expect(first).toContain('Premier');
    expect(second).toContain('Second');
    expect(second).toContain('data-off=""');
    expect(out.match(/ol-b-title/g)).toHaveLength(3);
  });
  it('compte les rangées de chaque onglet à part', () => {
    const css = layoutCss(page);
    for (const id of ['a', 'b', 'o']) expect(css).toContain(`.b-${id}{grid-column:1/span 12;grid-row:1/span 1}`);
    expect(css).toContain('.b-apres{grid-column:1/span 12;grid-row:2/span 1}');
  });
  it('ordonne le sommaire onglet par onglet', () => {
    expect(collectHeadings(page).map((h) => h.text)).toEqual(['Premier', 'Second', 'Après']);
  });
  it('écarte les blocs sans onglet et les onglets imbriqués', () => {
    const blocks = layout(block('o', 'tabs', 1, { tabs }), block('a', 'title', 1, {}, one), block('x', 'title', 2, {}, { id: 'o', tab: 'absent' }), block('y', 'title', 3, {}, { id: 'absent', tab: 't1' }), block('z', 'tabs', 2, { tabs }, one)).sections[0]!.blocks;
    expect(dropOrphans(blocks).map((b: Block) => b.id)).toEqual(['o', 'a']);
  });
  it('emporte son contenu quand il est réservé aux membres', () => {
    const reserved = layout(block('o', 'tabs', 1, { tabs }, undefined, { visibility: 'members' }), block('a', 'title', 1, { text: 'Secret' }, one));
    expect(ids(publicLayout(reserved))).toEqual([]);
    expect(ids(currentLayout(page, ctx.today))).toEqual(ids(page));
  });
  it('fonctionne dans un bloc modèle inséré deux fois', () => {
    const template = { _id: 'm', name: 'M', description: '', fields: [], sync: true, css: '', layout: layout(block('o', 'tabs', 1, { tabs }), block('a', 'title', 1, { text: 'Modèle' }, one)) } as unknown as BlockTemplate;
    const out = renderToStaticMarkup(<LayoutView layout={expandLayout(layout(block('i', 'modele', 1, { templateId: 'm' }), block('j', 'modele', 2, { templateId: 'm' })), [template])} ctx={ctx} />);
    expect(out.match(/Modèle<\//g)).toHaveLength(2);
    expect(out).toContain('id="panel-i-o-t1"');
  });
  it('reste relié à son contenu quand la page est copiée', () => {
    const blocks = cloneContent({ title: '', css: '', seo: { title: '', description: '', image: '', noindex: false }, layout: page }).layout.sections[0]!.blocks;
    const tabsBlock = blocks.find((b) => b.type === 'tabs')!;
    expect(tabsBlock.id).not.toBe('o');
    expect(blocks.filter((b) => b.parent?.id === tabsBlock.id)).toHaveLength(2);
  });
  it('survit à une réécriture par l’IA, et refuse un onglet inconnu', () => {
    const again = buildLayout(describeLayout(page), page);
    expect(again.sections[0]!.blocks.map((b) => [b.id, b.parent, b.layout.desktop])).toEqual(page.sections[0]!.blocks.map((b) => [b.id, b.parent, b.layout.desktop]));
    const created = buildLayout([{ blocks: [{ id: 'neuf', type: 'tabs', props: {} }, { type: 'title', props: {}, parent: { id: 'neuf', tab: 't1' } }] }]).sections[0]!.blocks;
    expect(created[1]!.parent).toEqual({ id: created[0]!.id, tab: 't1' });
    expect(() => buildLayout([{ blocks: [{ type: 'title', props: {}, parent: { id: 'rien', tab: 't1' } }] }])).toThrow('Invalid parent');
  });
});
