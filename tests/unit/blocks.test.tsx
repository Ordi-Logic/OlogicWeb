import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { collectHeadings, currentLayout, fillVars, getBlock, LayoutView, type RenderContext } from '@ologic/blocks';
import { zLayout, type Block } from '@ologic/shared';
import { parseVideo } from '../../packages/blocks/src/video/parse';
import { parsePosition } from '../../packages/blocks/src/map/parse';
import { parseAmount } from '../../packages/blocks/src/goal';
import { instantIn } from '../../packages/blocks/src/countdown';

const ctx: RenderContext = { mode: 'public', siteName: 'Site', language: 'fr', lang: 'fr', base: '', pages: [], menus: [], forms: [], posts: [], categories: [], viewer: null, canRegister: false, canSubscribe: false, canReset: false, headings: [], vars: {}, data: {}, path: '/', today: '2026-06-15', url: '', title: 'Site', pageNumber: 1, formSent: '', formError: '' };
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

  it('présente le menu vertical en sections, sans toucher au menu horizontal', () => {
    expect(show({ orientation: 'vertical', submenu: 'sections' }, ['dropdown'])).toContain('class="ol-menu ol-menu-vertical ol-menu-collapse ol-menu-sections"');
    expect(show({ submenu: 'sections' }, ['dropdown'])).not.toContain('ol-menu-sections');
  });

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

  it('replie en bouton aux écrans choisis, à la position choisie', () => {
    const classes = 'class="ol-menu ol-menu-horizontal ol-menu-collapse';
    expect(show({ collapseOn: 'mobile', togglePosition: 'auto' }, ['dropdown'])).toContain(`${classes}"`);
    expect(show({ collapseOn: 'tablet', togglePosition: 'right' }, ['dropdown'])).toContain(`${classes} ol-collapse-tablet ol-toggle-right"`);
    expect(show({ collapseOn: 'always', togglePosition: 'left' }, ['dropdown'])).toContain(`${classes} ol-collapse-always ol-toggle-left"`);
    const off = show({ collapse: false, collapseOn: 'always', togglePosition: 'right' }, ['dropdown']);
    expect(off).toContain('class="ol-menu ol-menu-horizontal"');
    expect(off).not.toContain('ol-menu-toggle');
  });

  it('ouvre dans l’accordéon la branche de la page courante', () => {
    const props = { orientation: 'vertical', submenu: 'accordion' };
    expect(show(props, ['dropdown'])).not.toContain('is-open');
    const out = show(props, ['dropdown'], { path: '/fond' });
    expect(out.match(/is-open/g)).toHaveLength(2);
    expect(out.match(/aria-expanded="true"/g)).toHaveLength(2);
  });
});

describe('carte et coordonnées', () => {
  it('lit une position écrite ou une adresse OpenStreetMap', () => {
    const expected = { lat: 45.5017, lon: -73.5673 };
    for (const value of ['45.5017, -73.5673', ' 45.5017;-73.5673 ', 'https://www.openstreetmap.org/#map=17/45.5017/-73.5673', 'https://openstreetmap.org/?mlat=45.5017&mlon=-73.5673#map=12/10/10'])
      expect(parsePosition(value), value).toEqual(expected);
    for (const value of ['', '45.5', '91, 0', '0, 181', '45,5, -73,5', 'Montréal', 'https://exemple.ca/#map=17/45/-73', 'javascript:alert(1)'])
      expect(parsePosition(value), value).toBeNull();
  });
  it('ne charge la carte qu’au clic', () => {
    const out = html('map', { position: '45.5, -73.5', address: '1, rue Principale', phone: '514 555-0100', email: 'info@exemple.ca' });
    expect(out).not.toContain('<iframe');
    expect(out).toContain('data-embed="https://www.openstreetmap.org/export/embed.html?bbox=');
    expect(out).toContain('href="tel:5145550100"');
    expect(out).toContain('href="mailto:info@exemple.ca"');
    expect(out).toContain('Itinéraire');
  });
  it('affiche le plan sans clic si demandé', () => {
    const out = html('map', { position: '45.5, -73.5', autoLoad: true });
    expect(out).toContain('<iframe src="https://www.openstreetmap.org/export/embed.html?bbox=');
    expect(out).toContain('loading="lazy"');
    expect(out).not.toContain('data-embed');
  });
  it('affiche les coordonnées sans position, et rien sans contenu', () => {
    const out = html('map', { address: '1, rue Principale' });
    expect(out).toContain('<address>');
    expect(out).not.toContain('data-embed');
    expect(html('map')).toBe('');
    expect(html('map', {}, { mode: 'edit' })).toContain('ol-placeholder');
  });
});

describe('documents à télécharger', () => {
  it('indique le nom, le type et la taille', () => {
    const out = html('downloads', { items: [{ file: '/media/a1/Tarifs%202026.pdf', title: '', description: 'Prix' }] }, { files: { a1: 20480 } });
    expect(out).toContain('<a href="/media/a1/Tarifs%202026.pdf" download="">Tarifs 2026.pdf</a>');
    expect(out).toContain('(PDF, 20 Ko)');
  });
  it('se remplit depuis une source et n’affiche rien sans fichier', () => {
    expect(html('downloads', {}, {}, [{ file: 'https://exemple.ca/a.zip', title: 'Archive' }])).toContain('Archive');
    expect(html('downloads')).toBe('');
    expect(html('downloads', {}, { mode: 'edit' })).toContain('ol-placeholder');
  });
});

describe('annonce', () => {
  it('ne s’affiche que dans sa période, bornes incluses', () => {
    for (const period of [{}, { startDate: '2026-06-15' }, { endDate: '2026-06-15' }]) expect(html('announcement', period), JSON.stringify(period)).toContain('Votre annonce ici.');
    for (const period of [{ startDate: '2026-06-16' }, { endDate: '2026-06-14' }]) expect(html('announcement', period), JSON.stringify(period)).toBe('');
  });
  it('reste visible dans l’éditeur, avec la mention', () => {
    const out = html('announcement', { endDate: '2000-01-01' }, { mode: 'edit' });
    expect(out).toContain('Hors période');
    expect(out).toContain('Votre annonce ici.');
  });
  it('dit son niveau en texte', () => {
    expect(html('announcement', { level: 'urgent' })).toContain('<span class="ol-sr-only">Urgent : </span>');
  });
});

describe('agenda', () => {
  const event = (title: string, date: string, more: Record<string, string> = {}) => ({ title, date, endDate: '', time: '', place: '', description: '', href: '', ...more });
  const items = [event('Loin', '2026-09-01'), event('Passé', '2026-01-01'), event('Proche', '2026-06-20'), event('En cours', '2026-06-01', { endDate: '2026-06-15' }), event('Ancien', '2025-01-01'), event('Sans date', ''), event('Impossible', '2026-02-30')];
  const titles = (out: string) => [...out.matchAll(/<h3>(.*?)<\/h3>/g)].map((m) => m[1]);

  it('trie et masque les événements passés ou sans date valide', () => {
    expect(titles(html('events', { items }))).toEqual(['En cours', 'Proche', 'Loin']);
    expect(titles(html('events', { items, limit: 2 }))).toEqual(['En cours', 'Proche']);
    expect(titles(html('events', { items, showPast: true }))).toEqual(['En cours', 'Proche', 'Loin', 'Passé', 'Ancien']);
  });
  it('affiche le message quand il ne reste rien', () => {
    expect(html('events', { items: [event('Passé', '2026-01-01')] })).toBe('<p>Aucun événement à venir.</p>');
  });
  it('remplit depuis une source, où la date peut porter une heure', () => {
    expect(titles(html('events', {}, {}, [{ title: 'Lié', date: '2026-07-01T19:00:00Z' }]))).toEqual(['Lié']);
  });
  it('fournit un fichier calendrier', () => {
    const ics = (more: Record<string, string>) => decodeURIComponent(/href="data:text\/calendar;charset=utf-8,([^"]+)"/.exec(html('events', { items: [event('Souper, fête', '2026-12-31', more)] }))![1]);
    const day = ics({ place: 'Salle A; bloc B' });
    expect(day).toContain('DTSTART;VALUE=DATE:20261231\r\nDTEND;VALUE=DATE:20270101\r\n');
    expect(day).toContain('SUMMARY:Souper\\, fête\r\nLOCATION:Salle A\\; bloc B\r\n');
    expect(ics({ time: '18:30' })).toContain('DTSTART:20261231T183000\r\n');
    expect(ics({ time: '18:30' })).not.toContain('DTEND');
    expect(html('events', { items, calendar: false })).not.toContain('text/calendar');
  });
});

describe('mise en page du jour', () => {
  const block = (id: string, type: string, props: Record<string, unknown>) => ({ id, type, props, layout: { desktop: { col: 1, span: 12, row: 1, rowSpan: 1 } } });
  it('retire le hors période, y compris dans un bloc modèle, et les sections vidées', () => {
    const old = block('a', 'announcement', { endDate: '2000-01-01' });
    const layout = zLayout.parse({ sections: [{ id: 's1', blocks: [old] }, { id: 's2', blocks: [block('b', 'modele', {}), block('c', 'events', { items: [{ title: 'Passé', date: '2000-01-01' }] })] }, { id: 's3', blocks: [] }] });
    (layout.sections[1].blocks[0] as Block).inner = zLayout.parse({ sections: [{ id: 'i1', blocks: [old] }] });
    const out = currentLayout(layout, '2026-06-15');
    expect(out.sections.map((s) => s.id)).toEqual(['s2', 's3']);
    expect(out.sections[0].blocks.map((b) => b.id)).toEqual(['c']);
    expect(out.sections[0].blocks[0].props.items).toEqual([]);
  });
});

describe('sondage', () => {
  const def = { _id: 's1', name: 'Sortie', description: '', fields: [{ id: 'q', name: 'jour', type: 'radio' as const, label: 'Quel jour?', required: false, placeholder: '', help: '', options: ['Samedi', 'Dimanche'], half: false }], access: 'public' as const, results: 'voted' as const, open: true, closesOn: '', createdAt: '', updatedAt: '' };
  const show = (extra: Partial<RenderContext> = {}, poll: Partial<typeof def> = {}) => html('poll', { pollId: 's1' }, { polls: [{ ...def, ...poll }], ...extra });

  it('propose les choix, avec le captcha pour un visiteur seulement', () => {
    expect(show()).toContain('data-captcha="/sondages/s1/captcha"');
    expect(show({ viewer: { name: 'Ada' } })).not.toContain('data-captcha');
  });
  it('invite à se connecter pour un sondage des membres', () => {
    const out = show({}, { access: 'members' as never });
    expect(out).toContain('Connectez-vous pour voter.');
    expect(out).not.toContain('<form');
  });
  it('montre les résultats reçus et la clôture', () => {
    const results = { total: 4, counts: { jour: [3, 1] }, answered: { jour: 4 } };
    expect(show({ pollStates: { s1: { voted: true, results } } })).toContain('75 % (3)');
    expect(show({}, { closesOn: '2026-06-14' })).toContain('Ce sondage est terminé.');
  });
});

/** Les montants et les dates portent des espaces insécables : on compare avec des espaces ordinaires. */
const spaces = (s: string) => s.replace(/[\u00a0\u202f]/g, ' ');

describe('jauge d’objectif', () => {
  it('lit les montants écrits de diverses façons', () => {
    for (const [value, n] of [['6 200,50 $', 6200.5], ['$6,200.50', 6200.5], ['1.234.567', 1234567], ['1,234,567', 1234567], ['62', 62]] as const) expect(parseAmount(value), value).toBe(n);
    for (const value of ['', 'bientôt', '$']) expect(parseAmount(value), value).toBeNull();
  });
  it('affiche la progression, plafonne la barre et termine la campagne', () => {
    const out = spaces(html('goal', { current: 6200, target: 10000, buttonLabel: 'Donner' }));
    expect(out).toContain('6 200 $ sur 10 000 $');
    expect(out).toContain('width:62%');
    expect(out).toContain('Donner');
    const beyond = spaces(html('goal', { current: 1999, target: 1000, currency: 'none', unit: 'membres' }));
    expect(beyond).toContain('width:100%');
    expect(beyond).toContain('199 %');
    expect(beyond).toContain('membres sur');
    const over = html('goal', { current: 999, target: 1000, endDate: '2026-06-14', buttonLabel: 'Donner' });
    expect(over).toContain('Campagne terminée');
    expect(over).toContain('99');
    expect(over).not.toContain('Donner');
    expect(html('goal', { endDate: '2026-06-15' })).toContain('Jusqu’au');
    expect(html('goal', { target: 0 })).toBe('');
  });
  it('prend les montants d’une source et garde ceux du bloc s’ils sont illisibles', () => {
    const def = getBlock('goal')!;
    expect(def.applyRow!({ ...(def.defaults as object), current: 5, target: 100 }, { current: '6 200,50 $', target: '?' })).toMatchObject({ current: 6200.5, target: 100 });
  });
});

describe('compte à rebours', () => {
  it('lit l’heure dans le fuseau du site, heure avancée comprise', () => {
    expect(new Date(instantIn('2026-01-15', '19:30', 'America/Toronto')).toISOString()).toBe('2026-01-16T00:30:00.000Z');
    expect(new Date(instantIn('2026-07-15', '19:30', 'America/Toronto')).toISOString()).toBe('2026-07-15T23:30:00.000Z');
    expect(new Date(instantIn('2026-03-08', '12:00', 'America/Toronto')).toISOString()).toBe('2026-03-08T16:00:00.000Z');
    expect(new Date(instantIn('2026-07-15', '', 'UTC')).toISOString()).toBe('2026-07-15T00:00:00.000Z');
  });
  it('vise la date choisie, puis affiche le message', () => {
    vi.setSystemTime(new Date('2026-06-15T12:00:00Z'));
    const out = html('countdown', { date: '2026-06-20', time: '19:30' }, { timeZone: 'UTC' });
    expect(out).toContain('data-countdown="2026-06-20T19:30:00.000Z"');
    expect(out).toContain('Dans 5 jours');
    const done = html('countdown', { date: '2026-06-15', doneText: 'Commencé' }, { timeZone: 'UTC' });
    expect(done).toContain('>Commencé</p>');
    expect(done).not.toContain('data-countdown=');
    expect(html('countdown')).toBe('');
    vi.useRealTimers();
  });
  it('choisit la prochaine activité', () => {
    vi.setSystemTime(new Date('2026-06-15T12:00:00Z'));
    const activity = (id: string, date: string) => ({ _id: id, title: `Activité ${id}`, date, endDate: '', time: '10:00', place: 'Local', description: '', signup: true, expired: false, full: false, access: 'public' as const, category: '', categoryLabel: '', deadline: '', places: null });
    const activities = [activity('loin', '2026-09-01'), activity('proche', '2026-07-01'), activity('passee', '2026-06-15')];
    const out = html('countdown', { source: 'activity', buttonLabel: 'S’inscrire' }, { activities, timeZone: 'UTC' });
    expect(out).toContain('<a href="/activite/proche">Activité proche</a>');
    expect(out).toContain('class="ol-button ol-button-solid" href="/activite/proche"');
    expect(html('countdown', { source: 'activity' }, { activities: [] })).toContain('Aucune activité à venir.');
    vi.useRealTimers();
  });
});

describe('commanditaires et chronologie', () => {
  const items = [
    { name: 'Bronze inc.', logo: '', href: '', level: 'bronze', endDate: '' },
    { name: 'Or ltée', logo: '/assets/or.svg', href: 'https://exemple.ca', level: 'gold', endDate: '2026-06-15' },
    { name: 'Ancien', logo: '', href: '', level: 'silver', endDate: '2026-06-14' },
  ];
  it('classe par niveau et retire les commandites terminées', () => {
    const out = html('sponsors', { items });
    expect(out).toMatch(/ol-sponsors-gold.*<a href="https:\/\/exemple.ca"><img [^>]*alt="Or ltée".*ol-sponsors-bronze.*Bronze inc\./s);
    expect(out).not.toContain('Ancien');
    expect(out).not.toContain('ol-sponsors-silver');
    expect(html('sponsors', { items }, { mode: 'edit' })).toContain('masquées sur le site : 1');
    const def = getBlock('sponsors')!;
    expect((def.atDate!({ ...(def.defaults as object), items }, '2026-06-15') as { items: unknown[] }).items).toHaveLength(2);
    expect(html('sponsors', {}, {}, [{ name: 'Source', level: 'Argent' }])).toContain('ol-sponsors-silver');
  });
  it('garde l’ordre saisi des étapes', () => {
    const out = html('timeline', { items: [{ date: '2004', title: 'Local', text: '' }, { date: '1985', title: 'Fondation', text: 'Début' }] });
    expect(out).toMatch(/2004.*Local.*1985.*Fondation.*Début/s);
    expect(html('timeline')).toBe('');
  });
});

const activite = (id: string, date: string, more: Partial<NonNullable<RenderContext['activities']>[number]> = {}) => ({ _id: id, title: `Titre ${id}`, date, endDate: '', time: '', place: '', description: '', access: 'public' as const, category: '', categoryLabel: '', deadline: '', signup: true, expired: false, full: false, places: null, ...more });
const titres = (out: string) => [...out.matchAll(/Titre (\w+)<\/a><\/h[34]>/g)].map((m) => m[1]);

describe('agenda des activités : filtres et présentations', () => {
  const activities = [
    activite('a', '2026-06-20', { category: 'Sport', categoryLabel: 'Sport' }),
    activite('b', '2026-07-10', { access: 'members', full: true, places: 0 }),
    activite('c', '2026-10-01', { signup: false }),
    activite('d', '2026-06-02'),
  ];
  const show = (props: Record<string, unknown> = {}) => html('events', { source: 'activities', ...props }, { activities });

  it('filtre selon les inscriptions, le public, la catégorie et la période', () => {
    expect(titres(show())).toEqual(['a', 'b', 'c']);
    expect(titres(show({ signupFilter: 'open' }))).toEqual(['a', 'b']);
    expect(titres(show({ signupFilter: 'available' }))).toEqual(['a']);
    expect(titres(show({ access: 'members' }))).toEqual(['b']);
    expect(titres(show({ category: 'Sport' }))).toEqual(['a']);
    expect(titres(show({ period: '7' }))).toEqual(['a']);
    expect(titres(show({ period: '30' }))).toEqual(['a', 'b']);
    expect(titres(show({ period: 'month' }))).toEqual(['a']);
    expect(titres(show({ period: 'month', showPast: true }))).toEqual(['a', 'd']);
    expect(show({ category: 'Autre' })).toContain('Aucun événement à venir.');
  });
  it('applique la période avant la limite d’une source', () => {
    const rows = [{ title: 'Loin', date: '2026-09-01' }, { title: 'Proche', date: '2026-06-20' }];
    const def = getBlock('events')!;
    expect(def.selectRows!({ ...def.defaults, period: '7' }, rows, ctx.today).map((r) => r.title)).toEqual(['Proche']);
  });
  it('présente en liste, par mois, en liste compacte et en cartes', () => {
    expect(show({ view: 'months' })).toMatch(/<h3>juin 2026<\/h3>.*<h4>.*Titre a.*<h3>juillet 2026<\/h3>.*Titre b/s);
    expect(titres(show({ view: 'compact' }))).toEqual(['a', 'b', 'c']);
    expect(show({ view: 'compact' })).toContain('ol-date-badge');
    expect(show({ view: 'cards', columns: 2, limit: 2 })).toContain('--cols:2');
    expect(titres(show({ view: 'cards', limit: 2 }))).toEqual(['a', 'b']);
  });
});

describe('agenda en calendrier', () => {
  const event = (title: string, date: string, endDate = '') => ({ title, date, endDate, time: '', place: '', description: '', href: '' });
  const captions = (out: string) => [...out.matchAll(/<caption>(.*?)<\/caption>/g)].map((m) => m[1]);
  const show = (items: ReturnType<typeof event>[], props: Record<string, unknown> = {}, today = '2026-06-15') => html('events', { view: 'calendar', items, limit: 1, period: '7', ...props }, { today });
  const busy = (out: string) => [...out.matchAll(/<td class="ol-cal-busy"[^>]*><time dateTime="([\d-]+)"/g)].map((m) => m[1]);

  it('va du mois courant au dernier événement, sans limite ni période', () => {
    const out = show([event('Passé du mois', '2026-06-01'), event('Mois passé', '2026-05-30'), event('Plus tard', '2026-08-03')]);
    expect(captions(out)).toEqual(['juin 2026', 'juillet 2026', 'août 2026']);
    expect(busy(out)).toEqual(['2026-06-01', '2026-08-03']);
    expect(captions(show([]))).toEqual(['juin 2026']);
  });
  it('répète un événement chaque jour, d’une année et d’un mois à l’autre', () => {
    const out = show([event('Camp', '2026-12-30', '2027-01-02')], {}, '2026-12-15');
    expect(captions(out)).toEqual(['décembre 2026', 'janvier 2027']);
    expect(busy(out)).toEqual(['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02']);
  });
  it('donne à février son nombre de jours et commence la semaine le dimanche', () => {
    const out = show([], {}, '2028-02-10');
    expect(out.match(/<time /g)).toHaveLength(29);
    // Le 1er février 2028 est un mardi : deux cases vides le précèdent.
    expect(out).toContain('<tbody><tr><td class="ol-cal-out"></td><td class="ol-cal-out"></td><td><time dateTime="2028-02-01">');
  });
  it('s’arrête à douze mois, et remonte d’autant sur demande', () => {
    const items = [event('Ancien', '2020-01-01'), event('Lointain', '2030-01-01')];
    expect(captions(show(items))).toHaveLength(12);
    expect(captions(show(items, { showPast: true }))).toHaveLength(24);
    expect(captions(show(items, { showPast: true }))[0]).toBe('juin 2025');
  });
});

describe('bloc activité', () => {
  const activities = [activite('loin', '2026-09-01'), activite('proche', '2026-07-01', { places: 3, description: 'Détails ici' }), activite('passee', '2026-06-01', { signup: false })];
  const show = (props: Record<string, unknown> = {}, extra: Partial<RenderContext> = {}) => html('activity', props, { activities, ...extra });

  it('montre la prochaine, selon les filtres, ou celle qui est choisie', () => {
    expect(titres(show())).toEqual(['proche']);
    expect(show()).toContain('Places disponibles : 3');
    expect(titres(show({ choice: 'chosen', activityId: 'loin' }))).toEqual(['loin']);
    const past = show({ choice: 'chosen', activityId: 'passee', format: 'form' });
    expect(past).toContain('Activité terminée');
    expect(past).not.toContain('<form');
    expect(show({ choice: 'chosen', activityId: 'inconnue' })).toBe('<p>Aucune activité à venir.</p>');
    expect(show({ choice: 'chosen' }, { mode: 'edit' })).toContain('ol-placeholder');
    expect(show({ category: 'Autre' })).toBe('<p>Aucune activité à venir.</p>');
  });
  it('n’annonce la fermeture que si le dernier jour d’inscription est passé', () => {
    const closed = (expired: boolean) => show({ format: 'form' }, { activities: [activite('x', '2026-07-01', { signup: false, expired })] });
    expect(closed(true)).toContain('Les inscriptions sont fermées.');
    expect(closed(false)).not.toContain('Les inscriptions sont fermées.');
    expect(closed(false)).not.toContain('<form');
  });
  it('a un format bannière et un format compact', () => {
    expect(show({ format: 'banner' })).toContain('ol-activity-banner');
    expect(show({ format: 'compact' })).not.toContain('Détails ici');
    expect(show({ showDescription: false })).not.toContain('Détails ici');
    expect(show({ calendar: false })).not.toContain('text/calendar');
  });
  it('propose le formulaire selon la personne', () => {
    const visitor = show({ format: 'form' });
    expect(visitor).toContain('data-captcha="/activite/proche/captcha" action="/activite/proche"');
    expect(visitor).toContain('name="email"');
    const member = show({ format: 'form' }, { viewer: { name: 'M' }, path: '/page' });
    expect(member).toContain('<input type="hidden" name="_page" value="/page"/>');
    expect(member).not.toContain('name="email"');
    const signups = { proche: { fields: [], maxPersons: 4, capacity: 10, mine: { status: 'waiting' as const, persons: 1 } } };
    expect(show({ format: 'form' }, { signups })).toContain('Vous êtes sur la liste d’attente.');
    expect(show({ format: 'form' }, { activities: [activite('m', '2026-07-01', { access: 'members' })], path: '/page' })).toContain('/espace-membre/connexion?suite=%2Fpage');
  });
});
