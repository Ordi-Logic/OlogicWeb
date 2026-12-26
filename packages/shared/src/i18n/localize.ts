const LABEL_KEYS = new Set(['label', 'help', 'itemLabel', 'description', 'name']);

/**
 * Copie des définitions (blocs, grilles, réglages de thème) dont les libellés sont traduits. Les valeurs par défaut,
 * qui deviennent du contenu, ne changent pas; les couples `[valeur, libellé]` des listes de choix sont compris.
 */
export function localize<V>(value: V, translate: (text: string) => string): V {
  const walk = (v: unknown, key: string): unknown => {
    if (typeof v === 'string') return LABEL_KEYS.has(key) ? translate(v) : v;
    if (key === 'defaults' || key === 'empty') return v;
    if (Array.isArray(v)) {
      if (key === 'options') return v.map((o) => (Array.isArray(o) ? [o[0], translate(String(o[1]))] : walk(o, '')));
      return v.map((x) => walk(x, ''));
    }
    // Les objets de classe (schémas Zod) sont repris tels quels.
    if (!v || Object.getPrototypeOf(v) !== Object.prototype) return v;
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x, k)]));
  };
  return walk(value, '') as V;
}
