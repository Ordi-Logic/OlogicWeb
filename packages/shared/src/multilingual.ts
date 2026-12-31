// Contenu en deux langues. Un site bilingue a sa langue principale et l'autre. Les pages, articles, menus et blocs
// modèles traduits sont des documents à part, marqués `lang` et `translationOf`; l'original n'a ni l'un ni l'autre.
// Les catégories, formulaires et entrées gardent leur traduction dans `translations`.
import { langOf, type Lang } from './i18n';
import type { Activity, Category, FieldTexts, Form, FormField, Poll, Settings } from './schema/documents';

export const otherLang = (lang: Lang): Lang => (lang === 'fr' ? 'en' : 'fr');
export const mainLang = (settings: Pick<Settings, 'language'>): Lang => langOf(settings.language);
/** Langue des traductions, ou `null` pour un site en une seule langue. */
export const secondLang = (settings: Pick<Settings, 'language' | 'bilingual'>): Lang | null => (settings.bilingual ? otherLang(mainLang(settings)) : null);

/** Adresse d'un chemin du site sous le préfixe de langue (`''` ou `/en`). */
export const prefixed = (base: string, path: string) => (!base ? path : path === '/' ? base : `${base}${path}`);

/** Réglages vus depuis une langue : nom, description, variables et code de langue de la seconde. */
export function localSettings(settings: Settings, lang: Lang): Settings {
  if (lang !== secondLang(settings)) return settings;
  const own = settings.translations[lang];
  return {
    ...settings,
    language: lang,
    siteName: own?.siteName || settings.siteName,
    description: own?.description || settings.description,
    variables: settings.variables.map((v) => ({ ...v, value: own?.variables[v.name] || v.value })),
  };
}

export function localCategory<C extends Pick<Category, 'name' | 'description' | 'translations'>>(category: C, lang: Lang | null): C {
  const own = lang ? category.translations?.[lang] : undefined;
  return own ? { ...category, name: own.name || category.name, description: own.description || category.description } : category;
}

const localFields = (fields: FormField[], texts: FieldTexts = {}): FormField[] =>
  fields.map((f) => {
    const t = texts[f.id];
    return t ? { ...f, label: t.label || f.label, placeholder: t.placeholder || f.placeholder, help: t.help || f.help, optionLabels: f.options.map((o, i) => t.options[i] || o) } : f;
  });

export function localActivity<A extends Pick<Activity, 'title' | 'place' | 'description' | 'translations'> & { category?: string; fields?: FormField[] }>(activity: A, lang: Lang | null): A {
  const own = lang ? activity.translations?.[lang] : undefined;
  return own ? { ...activity, title: own.title || activity.title, place: own.place || activity.place, description: own.description || activity.description, category: own.category || activity.category, fields: localFields(activity.fields ?? [], own.fields) } : activity;
}

export function localPoll(poll: Poll, lang: Lang | null): Poll {
  const own = lang ? poll.translations?.[lang] : undefined;
  if (!own) return poll;
  return { ...poll, name: own.name || poll.name, description: own.description || poll.description, fields: localFields(poll.fields, own.fields) };
}

/** Formulaire affiché dans une langue. Les valeurs des choix restent celles d'origine; seuls leurs libellés changent. */
export function localForm(form: Form, lang: Lang | null): Form {
  const own = lang ? form.translations?.[lang] : undefined;
  if (!own) return form;
  return {
    ...form,
    name: own.name || form.name,
    submitLabel: own.submitLabel || form.submitLabel,
    successMessage: own.successMessage || form.successMessage,
    fields: localFields(form.fields, own.fields),
  };
}
