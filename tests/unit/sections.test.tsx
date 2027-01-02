import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { LayoutView, type RenderContext } from '@ologic/blocks';
import { zLayout, type Layout } from '@ologic/shared';
import { buildLayout, describeLayout } from '../../apps/server/src/ai/layout';
import { cloneContent } from '../../apps/server/src/templates';

const ctx: RenderContext = { mode: 'public', siteName: 'Site', language: 'fr', lang: 'fr', base: '', pages: [], menus: [], forms: [], posts: [], categories: [], viewer: null, canRegister: false, canSubscribe: false, canReset: false, headings: [], vars: {}, data: {}, path: '/', today: '2026-06-15', url: '', title: 'Club', pageNumber: 1, formSent: '', formError: '' };

const layout = (collapse?: object) => zLayout.parse({ sections: [{ id: 's', collapse, blocks: [{ id: 'a', type: 'title', props: { text: 'Contenu', level: 2 }, layout: { desktop: { col: 1, span: 12, row: 1, rowSpan: 1 } } }] }] }) as Layout;
const render = (l: Layout, more: Partial<RenderContext> = {}) => renderToStaticMarkup(<LayoutView layout={l} ctx={{ ...ctx, ...more }} />);

describe('section réductible', () => {
  it('laisse une section ordinaire inchangée', () => {
    expect(render(layout())).not.toContain('ol-collapse');
  });
  it('se ferme au départ, sauf demande contraire', () => {
    expect(render(layout({ title: 'Horaire de {{page}}' }))).toContain('<details class="ol-collapse"><summary class="ol-collapse-head ol-collapse-contained"><h2>Horaire de Club</h2></summary>');
    expect(render(layout({ title: 'Horaire', open: true }))).toContain('<details class="ol-collapse" open="">');
  });
  it('a un titre par défaut, dans la langue de la page', () => {
    expect(render(layout({}))).toContain('<h2>Afficher la suite</h2>');
    expect(render(layout({}), { lang: 'en' })).toContain('<h2>Show more</h2>');
  });
  it('reste dépliée dans l’éditeur', () => {
    const out = render(layout({ title: 'Horaire' }), { mode: 'edit' });
    expect(out).not.toContain('<details');
    expect(out).toContain('Contenu');
  });
  it('garde son réglage à la copie et à la réécriture par l’IA', () => {
    const page = layout({ title: 'Horaire', open: true });
    const copy = cloneContent({ title: '', css: '', seo: { title: '', description: '', image: '', noindex: false }, layout: page });
    expect(copy.layout.sections[0]!.collapse).toEqual({ title: 'Horaire', open: true });
    expect(buildLayout(describeLayout(page), page).sections[0]!.collapse).toEqual({ title: 'Horaire', open: true });
  });
});
