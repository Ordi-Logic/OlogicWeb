import { newId, zSettings, type Page } from '@ologic/shared';
import type { Store } from './store';
import { normalize, typeLookup } from './normalize';
import { builtinTemplates, builtinThemes, cloneContent, siteBase } from './templates';

/** Thèmes fournis avant leur ajout automatique : un site qui n'en a pas un l'a peut-être supprimé. */
const EARLIER_THEMES = ['entreprise', 'blog', 'portfolio', 'boutique', 'association', 'techno', 'circuit'].map((n) => `theme-${n}`);

/**
 * Ajoute à un site installé les thèmes fournis qu'il n'a jamais reçus. Chacun est noté dans `offeredThemes`,
 * pour qu'un thème supprimé ensuite ne revienne pas.
 */
export async function addNewThemes(store: Store): Promise<void> {
  if (!(await store.settings.findOne({ _id: 'site' }))) return;
  const offered = store.collection<{ _id: string }>('offeredThemes');
  const known = new Set([...EARLIER_THEMES, ...(await offered.find().toArray()).map((d) => d._id)]);
  const now = new Date().toISOString();
  for (const theme of await builtinThemes) {
    if (known.has(theme._id)) continue;
    // Un thème déjà importé à la main est conservé tel quel.
    await store.themes.updateOne({ _id: theme._id }, { $setOnInsert: { ...theme, createdAt: now, updatedAt: now } }, { upsert: true });
    await offered.updateOne({ _id: theme._id }, { $setOnInsert: { _id: theme._id } }, { upsert: true });
  }
}

/** Contenu de départ. N'ajoute que ce qui manque, donc peut être relancé sans risque. */
export async function seedSite(store: Store, siteName: string) {
  const now = new Date().toISOString();
  const stamp = { createdAt: now, updatedAt: now };
  const add = async (name: 'themes' | 'menus' | 'forms' | 'pages', docs: { _id: string }[]) => {
    for (const d of docs) await store.collection<{ _id: string }>(name).updateOne({ _id: d._id }, { $setOnInsert: d }, { upsert: true });
  };
  const themes = await builtinThemes;
  await add('themes', themes.map((t) => ({ ...t, ...stamp })));
  for (const { _id } of themes) await store.collection<{ _id: string }>('offeredThemes').updateOne({ _id }, { $setOnInsert: { _id } }, { upsert: true });
  const base = siteBase().data;
  const lookup = typeLookup(store);
  await add('forms', await Promise.all((base.forms ?? []).map(async (d) => ({ ...(await normalize('forms', d, lookup)), ...stamp }))));

  if (!(await store.pages.findOne({}))) {
    const templates = await builtinTemplates;
    const pages: Page[] = [
      ['accueil', 'accueil', 'Accueil'],
      ['services', 'services', 'Services'],
      ['blog', 'blog', 'Blogue'],
      ['contact', 'contact', 'Contact'],
    ].map(([id, slug, title]) => {
      const content = { ...cloneContent(templates.find((t) => t._id === `modele-${id}`)!.content), title };
      return { _id: `page-${id}`, kind: 'page' as const, slug, draft: content, published: content, publishedAt: now, version: 1, updatedBy: '', ...stamp };
    });
    const zones = await Promise.all((base.pages ?? []).map(async (d) => ({ ...(await normalize('pages', d, lookup)), publishedAt: now, ...stamp })));
    await add('pages', [...pages, ...zones]);
    await add('menus', await Promise.all((base.menus ?? []).map(async (d) => ({ ...(await normalize('menus', d, lookup)), ...stamp }))));
    if (!(await store.posts.findOne({}))) {
      await store.categories.updateOne({ _id: 'cat-nouvelles' }, { $setOnInsert: { name: 'Nouvelles', slug: 'nouvelles', parentId: '', description: '', ...stamp } }, { upsert: true });
      await store.posts.insertOne({ _id: newId(), title: 'Bienvenue sur votre nouveau site', slug: 'bienvenue', excerpt: "Ce premier article sert d'exemple. Modifiez-le ou supprimez-le dans l'administration.", cover: '/assets/demo/collines.svg', categories: ['cat-nouvelles'], html: "<p>Cet article a été créé à l'installation. Ouvrez <strong>Articles</strong> dans l'administration pour le modifier.</p>", layout: { sections: [] }, status: 'published', publishedAt: now, author: '', startDate: '', endDate: '', ...stamp });
    }
  }
  await store.settings.updateOne({ _id: 'site' }, { $setOnInsert: { ...zSettings.parse({ siteName }), homePageId: 'page-accueil', activeThemeId: 'theme-entreprise', updatedAt: now } }, { upsert: true });
}
