import { newId, zExport, type Content, type ExportFile, type Layout, type Template, type Theme } from '@ologic/shared';
import { normalize } from './normalize';
import type { Store } from './store';
import { notFound } from './errors';
import site from '../../../templates/site.json';
import vierge from '../../../templates/pages/vierge.json';
import accueil from '../../../templates/pages/accueil.json';
import entreprise from '../../../templates/pages/entreprise.json';
import services from '../../../templates/pages/services.json';
import apropos from '../../../templates/pages/a-propos.json';
import portfolio from '../../../templates/pages/portfolio.json';
import blog from '../../../templates/pages/blog.json';
import contact from '../../../templates/pages/contact.json';
import themeEntreprise from '../../../templates/themes/entreprise.json';
import themeBlog from '../../../templates/themes/blog.json';
import themePortfolio from '../../../templates/themes/portfolio.json';
import themeBoutique from '../../../templates/themes/boutique.json';
import themeAssociation from '../../../templates/themes/association.json';
import themeTechno from '../../../templates/themes/techno.json';
import themeCircuit from '../../../templates/themes/circuit.json';
import themeCadetAir from '../../../templates/themes/cadet-air.json';

const noType = async () => null;

export const siteBase = (): ExportFile => zExport.parse(site);

export const builtinTemplates: Promise<Template[]> = Promise.all(
  [vierge, accueil, entreprise, services, apropos, portfolio, blog, contact].map((f) => normalize('templates', zExport.parse(f).data.templates![0], noType)),
);
export const builtinThemes: Promise<Theme[]> = Promise.all(
  [themeEntreprise, themeBlog, themePortfolio, themeBoutique, themeAssociation, themeTechno, themeCircuit, themeCadetAir].map((f) => normalize('themes', zExport.parse(f).data.themes![0], noType)),
);

export async function findTemplate(store: Store, id: string): Promise<Template> {
  const t = (await builtinTemplates).find((x) => x._id === id) ?? (await store.templates.findOne({ _id: id }));
  if (!t) throw notFound('Modèle');
  return t;
}

/** Copie un contenu avec de nouveaux identifiants, CSS de page compris. */
export function cloneContent(c: Content): Content {
  let css = c.css;
  const remap = (id: string, prefix: string) => {
    const next = newId();
    css = css.replace(new RegExp(`\\.${prefix}-${id}(?![\\w-])`, 'g'), `.${prefix}-${next}`);
    return next;
  };
  const layout: Layout = {
    sections: c.layout.sections.map((s) => {
      const ids = new Map(s.blocks.map((b) => [b.id, remap(b.id, 'b')]));
      return { ...s, id: remap(s.id, 's'), blocks: s.blocks.map((b) => ({ ...b, id: ids.get(b.id)!, ...(b.parent && { parent: { ...b.parent, id: ids.get(b.parent.id) ?? b.parent.id } }) })) };
    }),
  };
  return structuredClone({ ...c, css, layout });
}
