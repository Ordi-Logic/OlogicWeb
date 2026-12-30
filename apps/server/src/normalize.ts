import { zProduct, type Product, zActivity, type Activity, zBlockTemplate, zCategory, zContentType, zDataSource, zEntry, zForm, zMenu, zPage, zPoll, zPost, zTemplate, zTheme, type BlockTemplate, type Category, type Content, type ContentType, type DataSource, type Entry, type Form, type Menu, type Page, type Poll, type Post, type Template, type Theme } from '@ologic/shared';
import { cleanEntryTranslations, cleanEntryValues, cleanHtml, cleanLayout } from './sanitize';
import { HttpError } from './errors';
import type { Store } from './store';

export const cleanContent = (c: Content): Content => ({ ...c, layout: cleanLayout(c.layout) });

type TypeLookup = (id: string) => Promise<ContentType | null | undefined>;

export interface Docs {
  categories: Category; pages: Page; templates: Template; posts: Post; entries: Entry; themes: Theme; menus: Menu; forms: Form; polls: Poll; contentTypes: ContentType; dataSources: DataSource; blockTemplates: BlockTemplate; activities: Activity; products: Product;
}

/** Seul chemin d'écriture des contenus : API, import et navigateur de données passent tous ici. */
export const normalize = <C extends keyof Docs>(collection: C, doc: unknown, findType: TypeLookup) => normalizeAny(collection, doc, findType) as Promise<Docs[C]>;

async function normalizeAny(collection: keyof Docs, doc: unknown, findType: TypeLookup): Promise<Docs[keyof Docs]> {
  switch (collection) {
    case 'pages': {
      const p = zPage.parse(doc);
      return { ...p, draft: cleanContent(p.draft), published: p.published && cleanContent(p.published) };
    }
    case 'templates': {
      const t = zTemplate.parse(doc);
      return { ...t, content: cleanContent(t.content) };
    }
    case 'posts': {
      const p = zPost.parse(doc);
      return { ...p, html: cleanHtml(p.html), layout: cleanLayout(p.layout) };
    }
    case 'blockTemplates': {
      const t = zBlockTemplate.parse(doc);
      return { ...t, layout: cleanLayout(t.layout) };
    }
    case 'entries': {
      const e = zEntry.parse(doc);
      const type = await findType(e.typeId);
      if (!type) throw new HttpError(400, "La collection « {type} » de l'entrée {id} n'existe pas", undefined, { type: e.typeId, id: e._id });
      return { ...e, values: cleanEntryValues(type, e.values), ...(e.translations && { translations: cleanEntryTranslations(type, e.translations) }) };
    }
    case 'themes': return zTheme.parse(doc);
    case 'menus': return zMenu.parse(doc);
    case 'categories': return zCategory.parse(doc);
    case 'forms': return zForm.parse(doc);
    case 'polls': return zPoll.parse(doc);
    case 'contentTypes': return zContentType.parse(doc);
    case 'dataSources': return zDataSource.parse(doc);
    case 'activities': return zActivity.parse(doc);
    case 'products': return zProduct.parse(doc);
  }
}

export const typeLookup = (store: Store): TypeLookup => (id) => store.contentTypes.findOne({ _id: id });

/** Les valeurs d'en-tête (jetons d'API) ne quittent jamais le serveur. */
export const maskSource = (s: DataSource): DataSource => ({ ...s, headers: s.headers.map((h) => ({ name: h.name, value: '' })) });

/** Une valeur vide signifie « inchangée ». Le jeton n'est pas réutilisé si l'adresse vise un autre serveur. */
export function keepSecrets(next: DataSource, prev: DataSource | null): DataSource {
  if (!prev || new URL(prev.url).origin !== new URL(next.url).origin) return next;
  return { ...next, headers: next.headers.map((h) => (h.value ? h : { ...h, value: prev.headers.find((o) => o.name.toLowerCase() === h.name.toLowerCase())?.value ?? '' })) };
}
