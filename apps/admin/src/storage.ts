// Mémoire du navigateur. Il peut la refuser : l'administration fonctionne alors sans retenir les choix.
export const local = {
  get(key: string): string | null {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  /** Faux quand rien n'a pu être retenu. */
  set(key: string, value: string): boolean {
    try {
      localStorage.setItem(key, value);
      return true;
    } catch {
      return false;
    }
  },
  remove(key: string): void {
    try {
      localStorage.removeItem(key);
    } catch {
      // Rien n'avait été retenu.
    }
  },
};
