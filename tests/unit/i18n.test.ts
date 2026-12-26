import { describe, expect, it } from 'vitest';
import { BLOCKS } from '../../packages/blocks/src';
import { createT, en, FONTS, GRID_TEMPLATES, langOf, localize, THEME_PARTS, translate } from '../../packages/shared/src';

describe('traduction', () => {
  it('rend le français tel quel et l’anglais du dictionnaire, avec les paramètres', () => {
    expect(createT('fr')('Supprimer « {name} »?', { name: 'A' })).toBe('Supprimer « A »?');
    expect(createT('en')('Supprimer « {name} »?', { name: 'A' })).toBe('Delete “A”?');
  });
  it('ne touche pas aux variables du site ni aux textes inconnus', () => {
    expect(translate('en', 'Bonjour {{site}}', { site: 'x' })).toBe('Bonjour {{site}}');
    expect(translate('en', 'Mon modèle à moi')).toBe('Mon modèle à moi');
  });
  it('choisit la langue d’un code ou d’un en-tête', () => {
    expect(['en', 'en-CA,fr;q=0.8', 'fr-CA', 'de', undefined].map(langOf)).toEqual(['en', 'en', 'fr', 'fr', 'fr']);
  });
  it('garde les mêmes paramètres dans les deux langues', () => {
    const params = (s: string) => [...new Set(s.match(/\{+\w+\}+/g))].sort();
    for (const [fr, english] of Object.entries(en)) expect(params(english), fr).toEqual(params(fr));
  });
  it('a un anglais pour chaque libellé des blocs, des grilles et des réglages de thème', () => {
    const labels = new Set<string>();
    localize([BLOCKS, GRID_TEMPLATES, THEME_PARTS, FONTS], (s) => (labels.add(s), s));
    expect([...labels].filter((s) => s && !Object.hasOwn(en, s))).toEqual([]);
  });
});
