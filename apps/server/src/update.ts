import type { FastifyInstance } from 'fastify';
import type { UpdateStatus } from '@ologic/shared';
import pkg from '../../../package.json';
import { HttpError } from './errors';

const REPOSITORY = 'Ordi-Logic/OlogicWeb';
const RELEASES = `https://github.com/${REPOSITORY}/releases`;

/** Champs utiles de la réponse de GitHub; `null` : aucune Release publiée. */
export type FetchRelease = () => Promise<{ tag_name: string; name?: string | null; body?: string | null; html_url: string; published_at?: string | null } | null>;

/** La « latest » de GitHub écarte d'elle-même les brouillons et les préversions. */
export const githubRelease: FetchRelease = async () => {
  const res = await fetch(`https://api.github.com/repos/${REPOSITORY}/releases/latest`, {
    headers: { accept: 'application/vnd.github+json', 'user-agent': 'OlogicWeb' },
    signal: AbortSignal.timeout(8000),
  });
  if (res.status === 404) return null;
  if (res.status === 403 || res.status === 429) throw new HttpError(502, 'GitHub limite le nombre de demandes. Réessayez plus tard.');
  if (!res.ok) throw new HttpError(502, 'GitHub a répondu {status}', undefined, { status: res.status });
  return (await res.json()) as Awaited<ReturnType<FetchRelease>>;
};

const parse = (v: string) => /^v?(\d+)\.(\d+)\.(\d+)/.exec(v.trim())?.slice(1).map(Number);

/** `null` si l'une des deux versions n'est pas de la forme 1.2.3. */
export function isNewer(candidate: string, current: string): boolean | null {
  const a = parse(candidate), b = parse(current);
  if (!a || !b) return null;
  const i = a.findIndex((n, k) => n !== b[k]);
  return i >= 0 && a[i] > b[i];
}

export function registerUpdate(app: FastifyInstance, fetchRelease: FetchRelease) {
  app.get('/api/update', { config: { access: 'admin' } }, async (req): Promise<UpdateStatus> => {
    const release = await fetchRelease().catch((e: unknown) => {
      if (e instanceof HttpError) throw e;
      req.log.warn(e, 'Vérification de mise à jour impossible');
      throw new HttpError(502, 'Impossible de joindre GitHub. Vérifiez la connexion du serveur à Internet.');
    });
    if (!release) return { current: pkg.version, latest: null };
    return {
      current: pkg.version,
      latest: {
        version: release.tag_name,
        name: release.name || release.tag_name,
        notes: (release.body ?? '').slice(0, 5000),
        url: release.html_url.startsWith(`${RELEASES}/`) ? release.html_url : RELEASES,
        publishedAt: release.published_at ?? null,
        newer: isNewer(release.tag_name, pkg.version),
      },
    };
  });
}
