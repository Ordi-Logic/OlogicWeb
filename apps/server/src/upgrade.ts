import { newId, slugify } from '@ologic/shared';
import type { Store } from './store';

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
