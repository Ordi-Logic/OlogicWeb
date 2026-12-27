import { isDeepStrictEqual } from 'node:util';
import { newId, slugify, type Theme } from '@ologic/shared';
import { normalize } from './normalize';
import type { Store } from './store';
import { builtinThemes } from './templates';

/**
 * Convertit les données écrites par une version antérieure (démarrage et importation).
 * La catégorie saisie en texte sur un article devient une vraie catégorie, et les articles reçoivent une mise en page
 * vide : leur texte reste dans `html` jusqu'à leur prochain enregistrement.
 */
export async function upgradeData(store: Store): Promise<void> {
  const posts = await store.posts.find({ $or: [{ categories: { $exists: false } }, { category: { $exists: true } }, { layout: { $exists: false } }] }).toArray();
  if (!posts.length) return;
  const known = await store.categories.find().toArray();
  for (const post of posts) {
    const { category, ...rest } = post;
    const ids = new Set(post.categories ?? []);
    const name = category?.trim();
    if (name) {
      let found = known.find((c) => c.name.toLowerCase() === name.toLowerCase());
      if (!found) {
        const base = slugify(name) || 'categorie';
        let slug = base;
        for (let n = 2; known.some((c) => c.slug === slug); n++) slug = `${base}-${n}`;
        const now = new Date().toISOString();
        found = { _id: newId(), name, slug, parentId: '', description: '', createdAt: now, updatedAt: now };
        await store.categories.insertOne(found);
        known.push(found);
      }
      ids.add(found._id);
    }
    await store.posts.replaceOne({ _id: post._id }, { ...rest, categories: [...ids], layout: post.layout ?? { sections: [] } });
  }
}

/**
 * Une seule fois : retire d'un site installé les thèmes fournis que les versions précédentes y copiaient d'office.
 * Seuls partent les thèmes inactifs et identiques à l'original, qu'on peut donc ajouter de nouveau sans rien perdre.
 */
export async function removeUnusedThemes(store: Store): Promise<void> {
  const settings = await store.settings.findOne({ _id: 'site' });
  if (!settings) return;
  const done = store.collection<{ _id: string }>('upgrades');
  if (await done.findOne({ _id: 'unused-themes' })) return;
  const content = ({ name, description, tokens, css }: Theme) => ({ name, description, tokens, css });
  for (const original of await builtinThemes) {
    const theme = await store.themes.findOne({ _id: original._id });
    if (theme && theme._id !== settings.activeThemeId && isDeepStrictEqual(content(await normalize('themes', theme, async () => null)), content(original))) await store.themes.deleteOne({ _id: theme._id });
  }
  await done.insertOne({ _id: 'unused-themes' });
}
