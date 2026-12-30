// Où chaque fichier de la médiathèque est cité. On cherche son adresse dans tout le contenu enregistré : champs, texte mis
// en forme et CSS compris, sans avoir à connaître les réglages de chaque bloc.
import type { MediaUse } from '@ologic/shared';
import type { Store } from './store';

const ADDRESS = /\/media\/([^/"'\\\s?#()<>]+)\//g;

/** Les utilisations de chaque fichier cité, par identifiant. Les anciennes versions publiées ne comptent pas. */
export async function mediaUsage(store: Store): Promise<Record<string, MediaUse[]>> {
  const usage: Record<string, MediaUse[]> = {};
  const add = (use: MediaUse, doc: unknown) => {
    for (const id of new Set([...JSON.stringify(doc).matchAll(ADDRESS)].map((m) => m[1]))) (usage[id] ??= []).push(use);
  };
  const [pages, posts, menus, blockTemplates, templates, themes, settings, forms, activities, categories, entries, redirects, trash, products] = await Promise.all([
    store.pages.find().toArray(),
    store.posts.find().toArray(),
    store.menus.find().toArray(),
    store.blockTemplates.find().toArray(),
    store.templates.find().toArray(),
    store.themes.find().toArray(),
    store.settings.find().toArray(),
    store.forms.find().toArray(),
    store.activities.find().toArray(),
    store.categories.find().toArray(),
    store.entries.find().toArray(),
    store.redirects.find().toArray(),
    store.trash.find().toArray(),
    store.products.find().toArray(),
  ]);
  for (const p of products) add({ type: 'product', id: p._id, title: p.name }, p);
  for (const p of pages) add({ type: 'page', id: p._id, title: p.draft.title, lang: p.lang }, p);
  for (const p of posts) add({ type: 'post', id: p._id, title: p.title, lang: p.lang }, p);
  for (const m of menus) add({ type: 'menu', id: m._id, title: m.name, lang: m.lang }, m);
  for (const t of blockTemplates) add({ type: 'blockTemplate', id: t._id, title: t.name, lang: t.lang }, t);
  for (const t of templates) add({ type: 'template', id: t._id, title: t.name }, t);
  for (const t of themes) add({ type: 'theme', id: t._id, title: t.name }, t);
  for (const s of settings) add({ type: 'settings', id: 'site', title: s.siteName }, s);
  for (const f of forms) add({ type: 'form', id: f._id, title: f.name }, f);
  for (const a of activities) add({ type: 'activity', id: a._id, title: a.title }, a);
  for (const c of categories) add({ type: 'category', id: c._id, title: c.name }, c);
  const types = new Map((await store.contentTypes.find().toArray()).map((t) => [t._id, t.name]));
  for (const e of entries) add({ type: 'entry', id: e.typeId, title: types.get(e.typeId) ?? e.typeId }, e);
  for (const r of redirects) add({ type: 'redirect', id: r._id, title: r._id }, r);
  for (const t of trash) add({ type: 'trash', id: t._id, title: 'draft' in t.doc ? t.doc.draft.title : t.doc.title }, t.doc);
  return usage;
}
