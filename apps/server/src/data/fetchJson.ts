import { lookup as dnsLookup } from 'node:dns';
import { isIP, type LookupFunction } from 'node:net';
import ipaddr from 'ipaddr.js';
import { Agent, request } from 'undici';
import type { DataSource } from '@ologic/shared';
import { HttpError } from '../errors';

const MAX_BYTES = 3 * 1024 * 1024;
const TIMEOUT = 5000;

/** Vrai pour une adresse Internet publique; faux pour le réseau local, la machine elle-même, etc. */
export function isPublicAddress(ip: string): boolean {
  try {
    return ipaddr.process(ip).range() === 'unicast';
  } catch {
    return false;
  }
}

/** Vérifie l'adresse au moment de la connexion, donc sans faille si le DNS change entre-temps. */
const guardedLookup: LookupFunction = (hostname, options, callback) => {
  dnsLookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return callback(err, '', 0);
    const safe = addresses.filter((a) => isPublicAddress(a.address));
    if (!safe.length) return callback(new Error(`Adresse privée refusée pour ${hostname}`), '', 0);
    if (options.all) return (callback as (e: null, a: typeof safe) => void)(null, safe);
    callback(null, safe[0].address, safe[0].family);
  });
};

const guarded = new Agent({ connect: { lookup: guardedLookup, timeout: TIMEOUT } });
const direct = new Agent({ connect: { timeout: TIMEOUT } });

export interface Download { status: number; /** `null` : statut autre que 200, ou réponse plus grosse que `maxBytes`. */ body: Buffer | null }

/** Télécharge une adresse sans atteindre le réseau privé, sauf pour les hôtes permis. Les redirections ne sont pas suivies. */
export async function download(url: URL, { headers, allowedPrivateHosts, maxBytes, timeout = TIMEOUT }: { headers: Record<string, string>; allowedPrivateHosts: string[]; maxBytes: number; timeout?: number }): Promise<Download> {
  const host = hostOf(url);
  const allowed = allowedPrivateHosts.includes(host);
  // Une adresse IP littérale ne passe pas par la résolution DNS : on la vérifie ici.
  if (!allowed && isIP(host) && !isPublicAddress(host)) throw new HttpError(502, 'Adresse privée refusée : {host}', undefined, { host });
  const res = await request(url, {
    dispatcher: allowed ? direct : guarded,
    headers: { 'user-agent': 'OlogicWeb', ...headers },
    signal: AbortSignal.timeout(timeout),
  });
  if (res.statusCode !== 200) {
    res.body.destroy();
    return { status: res.statusCode, body: null };
  }
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of res.body) {
    size += chunk.length;
    // Quitter la boucle ferme la connexion.
    if (size > maxBytes) return { status: 200, body: null };
    chunks.push(chunk);
  }
  return { status: 200, body: Buffer.concat(chunks) };
}

export const hostOf = (url: URL) => url.hostname.replace(/^\[|\]$/g, '').toLowerCase();

export async function fetchJson(source: Pick<DataSource, 'url' | 'headers'>, allowedPrivateHosts: string[]): Promise<unknown> {
  const headers = { accept: 'application/json', ...Object.fromEntries(source.headers.map((h) => [h.name, h.value])) };
  const { status, body } = await download(new URL(source.url), { headers, allowedPrivateHosts, maxBytes: MAX_BYTES });
  if (status !== 200) throw new HttpError(502, status >= 300 && status < 400 ? "L'API redirige vers une autre adresse ({status}); indiquez l'adresse finale" : "L'API a répondu {status}", undefined, { status });
  if (!body) throw new HttpError(502, 'Réponse trop volumineuse (maximum 3 Mo)');
  try {
    return JSON.parse(body.toString('utf8'));
  } catch {
    throw new HttpError(502, "La réponse de l'API n'est pas du JSON valide");
  }
}
