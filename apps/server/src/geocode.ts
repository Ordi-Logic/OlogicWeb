// Position d'un lieu écrit en texte, demandée à Nominatim (OpenStreetMap) par le serveur : le visiteur ne contacte rien.
import { createHash } from 'node:crypto';
import type { FastifyBaseLogger } from 'fastify';
import type { Env } from './env';
import type { Store } from './store';

interface Position { lat: number; lon: number }
/** `position` nulle : lieu inconnu de Nominatim, redemandé après `RETRY_UNKNOWN`. */
interface PlaceDoc { _id: string; position: Position | null; checkedAt: string }

const SEARCH = 'https://nominatim.openstreetmap.org/search';
/** La page attend la réponse : au-delà, elle s'affiche sans carte. */
const TIMEOUT = 3000;
/** Règle d'usage de Nominatim. */
const MIN_INTERVAL = 1000;
const FAILURE_PAUSE = 10 * 60_000;
const RETRY_UNKNOWN = 30 * 86_400_000;

export function createGeocoder(store: Store, env: Pick<Env, 'geocoding'>, request: typeof fetch, log: FastifyBaseLogger) {
  const places = store.collection<PlaceDoc>('places');
  let busy = false;
  let nextAt = 0;

  async function search(query: string): Promise<Position | null> {
    const url = `${SEARCH}?${new URLSearchParams({ format: 'jsonv2', limit: '1', q: query })}`;
    const res = await request(url, { headers: { 'user-agent': 'OlogicWeb', accept: 'application/json' }, signal: AbortSignal.timeout(TIMEOUT) });
    if (!res.ok) throw new Error(`Nominatim a répondu ${res.status}`);
    const found: unknown = await res.json();
    if (!Array.isArray(found)) throw new Error('Réponse de Nominatim non valide');
    if (!found.length) return null;
    const lat = Number.parseFloat(found[0].lat);
    const lon = Number.parseFloat(found[0].lon);
    if (!(Math.abs(lat) <= 90 && Math.abs(lon) <= 180)) throw new Error('Réponse de Nominatim non valide');
    return { lat, lon };
  }

  /** Nulle si le lieu est inconnu, ou pas encore vérifié : une visite suivante réessaiera. Ne lance jamais d'erreur. */
  return async function locate(place: string): Promise<Position | null> {
    const query = place.trim().replace(/\s+/g, ' ');
    if (!env.geocoding || !query) return null;
    try {
      const _id = createHash('sha256').update(query.toLowerCase()).digest('hex');
      const known = await places.findOne({ _id });
      if (known && (known.position || Date.now() - Date.parse(known.checkedAt) < RETRY_UNKNOWN)) return known.position;
      // Personne n'attend son tour : les visiteurs n'ont pas à faire la file pour une carte.
      if (busy || Date.now() < nextAt) return null;
      busy = true;
      try {
        const position = await search(query);
        nextAt = Date.now() + MIN_INTERVAL;
        await places.replaceOne({ _id }, { _id, position, checkedAt: new Date().toISOString() }, { upsert: true });
        return position;
      } catch (e) {
        nextAt = Date.now() + FAILURE_PAUSE;
        throw e;
      } finally {
        busy = false;
      }
    } catch (e) {
      log.warn(e, 'Lieu non localisé');
      return null;
    }
  };
}
export type Locate = ReturnType<typeof createGeocoder>;
