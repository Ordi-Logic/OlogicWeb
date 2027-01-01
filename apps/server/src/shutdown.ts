// Arrêt du serveur : chaque étape a son délai, pour que le stockage soit fermé avant que le système ne coupe.
interface Parts {
  app: { close: () => PromiseLike<unknown>; server: { closeAllConnections: () => void } };
  backups: { stop: () => Promise<unknown> };
  store: { close: () => Promise<unknown> };
}

/** Docker attend 10 s avant de tuer le processus : la somme des délais reste en dessous. */
export const SHUTDOWN_LIMITS = { connections: 4000, app: 7000, backups: 1000, store: 1000 };

/** Vrai si tout s'est fermé proprement. Une étape qui échoue ou traîne n'empêche pas les suivantes. */
export async function shutdown({ app, backups, store }: Parts, report: (message: string) => void, limits = SHUTDOWN_LIMITS): Promise<boolean> {
  let clean = true;
  async function step(name: string, limit: number, run: () => PromiseLike<unknown>) {
    let timer: NodeJS.Timeout | undefined;
    try {
      await Promise.race([
        run(),
        new Promise((_, reject) => (timer = setTimeout(() => reject(new Error('délai dépassé')), limit))),
      ]);
    } catch (e) {
      clean = false;
      report(`Arrêt, ${name} : ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      clearTimeout(timer);
    }
  }
  // Une réponse en flux retient la fermeture : passé ce délai, les connexions sont coupées.
  const force = setTimeout(() => app.server.closeAllConnections(), limits.connections);
  await step('serveur', limits.app, () => app.close());
  clearTimeout(force);
  await step('copie complète', limits.backups, () => backups.stop());
  await step('stockage', limits.store, () => store.close());
  return clean;
}
