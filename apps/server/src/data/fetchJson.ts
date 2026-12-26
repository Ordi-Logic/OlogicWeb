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

export async function fetchJson(source: Pick<DataSource, 'url' | 'headers'>, allowedPrivateHosts: string[]): Promise<unknown> {
  const url = new URL(source.url);
  const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  const allowed = allowedPrivateHosts.includes(host);
  // Une adresse IP littérale ne passe pas par la résolution DNS : on la vérifie ici.
  if (!allowed && isIP(host) && !isPublicAddress(host)) throw new HttpError(502, 'Adresse privée refusée : {host}', undefined, { host });
  const res = await request(url, {
    dispatcher: allowed ? direct : guarded,
    headers: { accept: 'application/json', 'user-agent': 'OlogicWeb', ...Object.fromEntries(source.headers.map((h) => [h.name, h.value])) },
    signal: AbortSignal.timeout(TIMEOUT),
  });
  if (res.statusCode !== 200) {
    res.body.destroy();
    throw new HttpError(502, res.statusCode >= 300 && res.statusCode < 400 ? "L'API redirige vers une autre adresse ({status}); indiquez l'adresse finale" : "L'API a répondu {status}", undefined, { status: res.statusCode });
  }
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of res.body) {
    size += chunk.length;
    if (size > MAX_BYTES) throw new HttpError(502, 'Réponse trop volumineuse (maximum 3 Mo)');
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new HttpError(502, "La réponse de l'API n'est pas du JSON valide");
  }
}
