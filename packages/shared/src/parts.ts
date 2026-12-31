/**
 * Réglages des composants dans un thème. Chaque clé est la variable CSS `--ol-<clé>` et la valeur
 * enregistrée est la valeur CSS elle-même; absente, BASE_CSS garde l'apparence par défaut.
 */
export type PartSetting = { key: string; label: string } & ({ kind: 'color' | 'size' } | { kind: 'choice'; options: [value: string, label: string][] });

const color = <K extends string>(key: K, label: string) => ({ key, label, kind: 'color' as const });
const size = <K extends string>(key: K, label: string) => ({ key, label, kind: 'size' as const });
const choice = <K extends string>(key: K, label: string, options: [string, string][]) => ({ key, label, kind: 'choice' as const, options });

const RADIUS: [string, string][] = [['0', 'Droit'], ['4px', 'Léger'], ['10px', 'Arrondi'], ['18px', 'Très arrondi'], ['999px', 'Pilule']];
const WEIGHT: [string, string][] = [['400', 'Normale'], ['500', 'Moyenne'], ['600', 'Demi-grasse'], ['700', 'Grasse']];
const CASE: [string, string][] = [['none', 'Normale'], ['uppercase', 'Majuscules']];
const SIZE: [string, string][] = [['0.875em', 'Petite'], ['1em', 'Normale'], ['1.125em', 'Grande']];
const SHADOW: [string, string][] = [['none', 'Aucune'], ['0 2px 6px #0000001f', 'Légère'], ['0 8px 24px #0000002e', 'Marquée']];

export const THEME_PARTS = [
  {
    id: 'form',
    label: 'Champs de formulaire',
    settings: [
      color('field-bg', 'Fond des champs'),
      color('field-text', 'Texte saisi'),
      color('field-border-color', 'Couleur de la bordure'),
      choice('field-border-width', 'Bordure', [['0', 'Aucune'], ['1px', 'Fine'], ['2px', 'Épaisse'], ['0 0 2px', 'Soulignée']]),
      choice('field-radius', 'Arrondi des champs', RADIUS),
      choice('field-padding', 'Densité des champs', [['0.4em 0.6em', 'Compacte'], ['0.65em 0.8em', 'Normale'], ['0.9em 1.1em', 'Aérée']]),
      choice('field-size', 'Taille du texte saisi', SIZE),
      choice('label-size', 'Taille des libellés', SIZE),
      choice('label-weight', 'Graisse des libellés', WEIGHT),
      choice('label-transform', 'Casse des libellés', CASE),
      color('label-color', 'Couleur des libellés'),
      color('field-focus', 'Contour du champ actif'),
      color('check-color', 'Cases et boutons radio'),
      choice('form-gap', 'Espace entre les champs', [['8px', 'Serré'], ['16px', 'Normal'], ['28px', 'Aéré']]),
      choice('submit-width', 'Bouton d’envoi', [['auto', 'Selon le texte'], ['100%', 'Pleine largeur']]),
    ],
  },
  {
    id: 'button',
    label: 'Boutons',
    settings: [
      choice('button-radius', 'Arrondi des boutons', RADIUS),
      choice('button-border-width', 'Épaisseur de la bordure', [['0', 'Aucune'], ['1px', 'Fine'], ['2px', 'Normale'], ['3px', 'Épaisse']]),
      choice('button-padding', 'Densité des boutons', [['0.45em 1em', 'Compacte'], ['0.7em 1.4em', 'Normale'], ['1em 2em', 'Aérée']]),
      choice('button-size', 'Taille du texte des boutons', SIZE),
      choice('button-weight', 'Graisse des boutons', WEIGHT),
      choice('button-transform', 'Casse des boutons', CASE),
      color('button-bg', 'Couleur des boutons'),
      color('button-text', 'Texte des boutons pleins'),
      choice('button-hover', 'Au survol', [['brightness(0.92)', 'Assombrir'], ['brightness(1.15)', 'Éclaircir'], ['none', 'Aucun effet']]),
      choice('button-shadow', 'Ombre des boutons', SHADOW),
    ],
  },
  {
    id: 'card',
    label: 'Cartes et blocs',
    settings: [
      color('card-bg', 'Fond des cartes'),
      color('card-text', 'Texte des cartes'),
      color('card-border-color', 'Bordure des cartes'),
      choice('card-border-width', 'Épaisseur de la bordure des cartes', [['0', 'Aucune'], ['1px', 'Fine'], ['2px', 'Épaisse']]),
      choice('card-radius', 'Arrondi des cartes', RADIUS.slice(0, -1)),
      choice('card-shadow', 'Ombre des cartes', SHADOW),
      choice('card-hover-shadow', 'Ombre des cartes au survol', SHADOW),
      choice('card-padding', 'Marge intérieure des cartes', [['12px', 'Compacte'], ['20px', 'Normale'], ['32px', 'Aérée']]),
      color('th-bg', 'Fond des en-têtes de tableau'),
      color('th-text', 'Texte des en-têtes de tableau'),
      color('accordion-line', 'Séparateurs d’accordéon'),
    ],
  },
  {
    id: 'text',
    label: 'Texte et liens',
    settings: [
      size('h1', 'Taille du titre 1'),
      size('h2', 'Taille du titre 2'),
      size('h3', 'Taille du titre 3'),
      size('h4', 'Taille du titre 4'),
      color('heading-color', 'Couleur des titres'),
      choice('heading-transform', 'Casse des titres', CASE),
      choice('heading-spacing', 'Espacement des lettres', [['-0.02em', 'Serré'], ['normal', 'Normal'], ['0.06em', 'Large']]),
      color('link-color', 'Couleur des liens'),
      choice('link-decoration', 'Soulignement des liens', [['underline', 'Toujours'], ['none', 'Jamais']]),
      color('link-hover', 'Liens au survol'),
    ],
  },
  {
    id: 'chrome',
    label: 'En-tête, menu et pied de page',
    settings: [
      color('header-bg', 'Fond de l’en-tête'),
      color('header-text', 'Texte de l’en-tête'),
      choice('header-position', 'Position de l’en-tête', [['static', 'Défile avec la page'], ['sticky', 'Reste en haut']]),
      choice('header-border', 'Bordure sous l’en-tête', [['0', 'Aucune'], ['1px', 'Fine'], ['4px', 'Épaisse']]),
      choice('menu-size', 'Taille des liens du menu', SIZE),
      choice('menu-weight', 'Graisse des liens du menu', WEIGHT),
      choice('menu-transform', 'Casse des liens du menu', CASE),
      color('menu-hover', 'Liens du menu au survol'),
      color('sidebar-bg', 'Fond des barres latérales'),
      color('sidebar-text', 'Texte des barres latérales'),
      color('footer-bg', 'Fond du pied de page'),
      color('footer-text', 'Texte du pied de page'),
    ],
  },
] satisfies { id: string; label: string; settings: PartSetting[] }[];

export type PartKey = (typeof THEME_PARTS)[number]['settings'][number]['key'];
export const PART_KEYS = THEME_PARTS.flatMap((g): PartKey[] => g.settings.map((s) => s.key));
