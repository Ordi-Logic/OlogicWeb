import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { collectHeadings, fillVars, getBlock, LayoutView, type RenderContext } from '@ologic/blocks';
import { zLayout } from '@ologic/shared';
import { parseVideo } from '../../packages/blocks/src/video/parse';

const ctx: RenderContext = { mode: 'public', siteName: 'Site', language: 'fr', pages: [], menus: [], forms: [], posts: [], categories: [], viewer: null, canRegister: false, headings: [], vars: {}, data: {}, path: '/', url: '', title: 'Site', pageNumber: 1, formSent: '', formError: '' };
const html = (type: string, props: Record<string, unknown> = {}, extra: Partial<RenderContext> = {}, rows?: Record<string, string>[]) => {
  const def = getBlock(type)!;
  return renderToStaticMarkup(<>{def.render({ props: { ...def.defaults, ...props }, ctx: { ...ctx, ...extra }, blockId: 'b1', rows })}</>);
};

describe('adresses de vidéo', () => {
  it('reconnaît YouTube, Vimeo et les fichiers', () => {
    for (const url of ['https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'https://youtu.be/dQw4w9WgXcQ', 'https://m.youtube.com/shorts/dQw4w9WgXcQ', 'https://www.youtube.com/embed/dQw4w9WgXcQ'])
      expect(parseVideo(url)).toMatchObject({ embed: 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1' });
    expect(parseVideo('https://youtu.be/dQw4w9WgXcQ?t=42s')).toMatchObject({ embed: expect.stringContaining('&start=42') });
    expect(parseVideo('https://vimeo.com/76979871')).toMatchObject({ embed: 'https://player.vimeo.com/video/76979871?autoplay=1&dnt=1' });
    expect(parseVideo('https://vimeo.com/76979871/abc123')).toMatchObject({ embed: expect.stringContaining('&h=abc123') });
    expect(parseVideo('https://exemple.ca/film.mp4?v=2')).toMatchObject({ kind: 'file' });
    expect(parseVideo('/assets/film.webm')).toMatchObject({ kind: 'file' });
  });
  it('refuse le reste', () => {
    for (const url of ['', '/contact', 'https://exemple.ca/watch?v=dQw4w9WgXcQ', 'https://youtube.com.exemple.ca/watch?v=dQw4w9WgXcQ', 'https://youtu.be/court', 'https://vimeo.com/about', 'http://exemple.ca/film.mp4', 'javascript:alert(1)'])
      expect(parseVideo(url), url).toBeNull();
  });
});

describe('nouveaux blocs', () => {
  it('place le logo avant le nom du site', () => {
    expect(html('menu', { logo: '/assets/logo.svg', showSiteName: true })).toContain('<a class="ol-brand" href="/"><img src="/assets/logo.svg" alt=""/>Site</a>');
    expect(html('menu', { logo: '/assets/logo.svg' })).toContain('alt="Site"/></a>');
    expect(html('menu')).not.toContain('ol-brand');
  });
  it('ne charge aucun lecteur avant le clic', () => {
    const out = html('video', { url: 'https://youtu.be/dQw4w9WgXcQ', title: 'Visite' });
    expect(out).not.toContain('<iframe');
    expect(out).not.toContain('<img');
    expect(out).toContain('href="https://www.youtube.com/watch?v=dQw4w9WgXcQ"');
    expect(out).toContain('data-title="Visite"');
  });
  it('signale une adresse non reconnue dans l’éditeur seulement', () => {
    expect(html('video', { url: '/x' }, { mode: 'edit' })).toContain('non reconnue');
    expect(html('video', { url: '/x' })).toBe('');
  });
  it('affiche la bannière, les cartes et l’accordéon', () => {
    expect(html('hero', { image: '/a.jpg', buttonLabel: 'Aller' })).toMatch(/ol-hero-image.*<h1>Bienvenue<\/h1>.*Aller/s);
    expect(html('cards')).toContain('Deuxième atout');
    const faq = html('accordion', { single: true, openFirst: true, items: [{ question: 'A ?', answer: '<p>a</p>' }, { question: 'B ?', answer: '<p>b</p>' }] });
    expect(faq.match(/name="faq-b1"/g)).toHaveLength(2);
    expect(faq.match(/ open=""/g)).toHaveLength(1);
  });
  it('n’assombrit pas la bannière par défaut et la met en pleine largeur sur demande', () => {
    expect(html('hero', { image: '/a.jpg' })).toContain('opacity:0');
    expect(html('hero')).not.toContain('ol-hero-full');
    expect(html('hero', { fullWidth: true })).toContain('ol-hero-full');
  });
  it('remplit l’accordéon depuis une source', () => {
    const out = html('accordion', {}, {}, [{ question: 'Depuis la source ?', answer: '<p>Oui</p>' }]);
    expect(out).toContain('Depuis la source ?');
    expect(out).not.toContain('Votre question');
  });
  it('construit le tableau à partir des colonnes associées', () => {
    const rows = [{ c1: 'Chaise', c2: 'Bois' }, { c1: 'Table', c2: 'Bois' }, { c1: 'Lampe', c2: 'Métal' }];
    const out = html('table', { columns: [{ label: 'Nom', filter: false }, { label: 'Matière', filter: true }], pageSize: 2 }, {}, rows);
    expect(out).toContain('<th scope="col">Matière</th>');
    expect(out.match(/<option/g)).toHaveLength(3);
    expect(out.match(/<tr>/g)).toHaveLength(4);
    expect(html('table', {}, {}, [])).toContain('Aucune donnée');
  });
  it('construit le carrousel, manuel ou automatique', () => {
    const images = [{ src: '/a.jpg' }, { src: '' }, { src: '/b.jpg', caption: 'Deux' }];
    const manual = html('carousel', { images });
    expect(manual.match(/<figure/g)).toHaveLength(2);
    expect(manual).not.toContain('data-autoplay');
    expect(manual).not.toContain('ol-carousel-play');
    const auto = html('carousel', { images, mode: 'auto', delay: 3 });
    expect(auto).toContain('data-autoplay="3"');
    expect(auto).toContain('ol-carousel-play');
    expect(html('carousel', { images: [{ src: '/a.jpg' }], mode: 'auto' })).not.toMatch(/<button|data-autoplay/);
    expect(html('carousel', { images }, {}, [{ src: '/c.jpg' }])).toContain('/c.jpg');
    expect(html('carousel', { images }, {}, [])).toBe('');
  });
  it('encode l’adresse et le titre dans les liens de partage', () => {
    const out = html('share', {}, { url: 'https://exemple.ca/a?b=1', title: 'Été & hiver' });
    expect(out).toContain('sharer.php?u=https%3A%2F%2Fexemple.ca%2Fa%3Fb%3D1');
    expect(out).toContain('text=%C3%89t%C3%A9%20%26%20hiver');
    expect(out).toContain('data-copy="https://exemple.ca/a?b=1"');
    for (const name of ['Facebook', 'X', 'LinkedIn', 'Courriel', 'Copier le lien']) expect(out).toContain(`aria-label="${name}"`);
    expect(out).not.toContain('>Facebook<');
    expect(out).not.toContain('wa.me');
    const none = { facebook: false, x: false, linkedin: false, email: false, copy: false };
    expect(html('share', none)).toBe('');
  });
  it('inscrit le titre de la bannière au sommaire', () => {
    const layout = zLayout.parse({ sections: [{ id: 's1', blocks: [{ id: 'h', type: 'hero', props: { text: 'Accueil' }, layout: { desktop: { col: 1, span: 12, row: 1, rowSpan: 1 } } }] }] });
    expect(collectHeadings(layout)).toEqual([{ blockId: 'h', anchor: 'accueil', level: 1, text: 'Accueil' }]);
  });
});

describe('variables', () => {
  it('remplace les variables connues et laisse les autres', () => {
    expect(fillVars('{{ nom }} et {{inconnue}} et {{constructor}}', { nom: 'Ada' })).toBe('Ada et {{inconnue}} et {{constructor}}');
  });
  it('échappe les valeurs dans le texte mis en forme, sans toucher aux liens', () => {
    const layout = zLayout.parse({ sections: [{ id: 's1', blocks: [{ id: 'p', type: 'paragraph', props: { html: '<p>Bonjour {{visiteur}}, {{page}}</p>', buttonLabel: '{{tel}}', buttonHref: '/a?x={{tel}}' }, layout: { desktop: { col: 1, span: 12, row: 1, rowSpan: 1 } } }] }] });
    const out = renderToStaticMarkup(<LayoutView layout={layout} ctx={{ ...ctx, title: 'Accueil', vars: { visiteur: '<img src=x>', tel: '555-0100' } }} />);
    expect(out).toContain('<p>Bonjour &lt;img src=x&gt;, Accueil</p>');
    expect(out).toContain('>555-0100</a>');
    expect(out).toContain('href="/a?x={{tel}}"');
  });
});

describe('formulaire dans une fenêtre', () => {
  const forms = [{ _id: 'f1', name: 'Contact', fields: [], submitLabel: 'Envoyer', successMessage: 'Merci' }] as unknown as RenderContext['forms'];

  it('reste dans la page par défaut', () => {
    const out = html('form', { formId: 'f1' }, { forms });
    expect(out).toContain('class="ol-form"');
    expect(out).not.toContain('<dialog');
  });
  it('s’ouvre par un bouton ou un lien', () => {
    const button = html('form', { formId: 'f1', display: 'button', buttonStyle: 'outline', triggerLabel: 'Écrivez-nous' }, { forms });
    expect(button).toContain('ol-button-outline">Écrivez-nous</button><dialog class="ol-modal" aria-label="Écrivez-nous"');
    const link = html('form', { formId: 'f1', display: 'link', modalTitle: 'Nous joindre' }, { forms });
    expect(link).toContain('class="ol-modal-link">Contact</button>');
    expect(link).toContain('<h2>Nous joindre</h2><form class="ol-form"');
  });
  it('ne montre que le bouton dans l’éditeur', () => {
    const out = html('form', { formId: 'f1', display: 'button' }, { forms, mode: 'edit' });
    expect(out).toContain('data-modal');
    expect(out).not.toContain('<dialog');
  });
});

describe('menu : présentations des sous-menus', () => {
  const leaf = (id: string, extra: object = {}) => ({ id, label: id, pageId: '', categoryId: '', href: `/${id}`, visibility: 'all' as const, description: '', image: '', subcategories: false, articles: 0, ...extra });
  const item = (display: string) => ({ ...leaf(`menu-${display}`, { description: `Titre ${display}` }), display, children: [{ ...leaf('tuile', { image: '/assets/tuile.jpg' }), children: [leaf('fond')] }, { ...leaf('seule'), children: [] }] });
  const menus = (...displays: string[]) => ({ menus: [{ _id: 'm', name: 'M', items: displays.map(item), createdAt: '', updatedAt: '' }] }) as unknown as Partial<RenderContext>;
  const show = (props: Record<string, unknown>, displays: string[], extra: Partial<RenderContext> = {}) => html('menu', { menuId: 'm', ...props }, { ...menus(...displays), ...extra });

  it('donne une classe à chaque présentation et marque le premier onglet', () => {
    for (const [display, classes] of [['list', 'ol-detail'], ['panel', 'ol-panel'], ['mega', 'ol-panel ol-mega'], ['cards', 'ol-panel ol-tiles'], ['tabs', 'ol-tabs']])
      expect(show({}, [display]), display).toContain(`class="has-children ${classes}"`);
    expect(show({}, ['tabs'])).toContain('class="has-children ol-tab-first"');
    expect(show({}, ['dropdown'])).not.toContain('ol-panel');
  });

  it('montre les images dans les cartes du menu seulement', () => {
    expect(show({}, ['cards'])).toContain('src="/assets/tuile.jpg" alt="" loading="lazy"');
    expect(show({}, ['panel'])).not.toContain('<img');
    expect(html('footer', { menuId: 'm' }, menus('cards'))).not.toContain('<img');
  });

  it('n’ajoute aucune classe avec les réglages par défaut', () => {
    expect(show({}, ['dropdown'])).toContain('class="ol-menu ol-menu-horizontal ol-menu-collapse"');
    expect(show({ openOn: 'click', align: 'center', linkStyle: 'pill', dropBackground: 'primary', dropFrame: 'accent', collapse: false }, ['dropdown']))
      .toContain('class="ol-menu ol-menu-horizontal ol-open-click ol-align-center ol-links-pill ol-drop-primary ol-frame-accent"');
    expect(show({ orientation: 'vertical', submenu: 'flyout', align: 'center', collapse: false }, ['dropdown'])).toContain('class="ol-menu ol-menu-vertical ol-menu-flyout"');
  });

  it('ouvre dans l’accordéon la branche de la page courante', () => {
    const props = { orientation: 'vertical', submenu: 'accordion' };
    expect(show(props, ['dropdown'])).not.toContain('is-open');
    const out = show(props, ['dropdown'], { path: '/fond' });
    expect(out.match(/is-open/g)).toHaveLength(2);
    expect(out.match(/aria-expanded="true"/g)).toHaveLength(2);
  });
});
