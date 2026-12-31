import { newId, zSettings, type Page } from '@ologic/shared';
import type { Store } from './store';
import { normalize, typeLookup } from './normalize';
import { ensureSidebars } from './upgrade';
import { builtinTemplates, builtinThemes, cloneContent, siteBase } from './templates';

/** Contenu de départ. N'ajoute que ce qui manque, donc peut être relancé sans risque. */
export async function seedSite(store: Store, siteName: string) {
  const now = new Date().toISOString();
  const stamp = { createdAt: now, updatedAt: now };
  const add = async (name: 'themes' | 'menus' | 'forms' | 'pages', docs: { _id: string }[]) => {
    for (const d of docs) await store.collection<{ _id: string }>(name).updateOne({ _id: d._id }, { $setOnInsert: d }, { upsert: true });
  };
  // Seul le thème actif est copié dans le site : les autres thèmes fournis s'ajoutent à la demande.
  await add('themes', (await builtinThemes).filter((t) => t._id === 'theme-entreprise').map((t) => ({ ...t, ...stamp })));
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
  await ensureSidebars(store);
  await store.collection<{ _id: string }>('upgrades').updateOne({ _id: 'unused-themes' }, { $setOnInsert: { _id: 'unused-themes' } }, { upsert: true });
  await store.settings.updateOne({ _id: 'site' }, { $setOnInsert: { ...zSettings.parse({ siteName }), homePageId: 'page-accueil', activeThemeId: 'theme-entreprise', updatedAt: now } }, { upsert: true });
}
