export class HttpError extends Error {
  constructor(public statusCode: number, message: string, public details?: unknown) {
    super(message);
  }
}
export const notFound = (what = 'Élément') => new HttpError(404, `${what} introuvable`);

/** Exécute les opérations une à la fois : utile aux règles qui portent sur plusieurs documents. */
export function createLock() {
  let tail: Promise<unknown> = Promise.resolve();
  return <T>(fn: () => Promise<T>): Promise<T> => {
    const run = tail.then(fn, fn);
    tail = run.catch(() => undefined);
    return run;
  };
}
