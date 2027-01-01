import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { zBinding } from '@ologic/shared';
import { applyFilters, createDataService, FAILURE_PAUSE, fieldPaths, getPath } from '../../apps/server/src/data/bindings';
import { fetchJson, isPublicAddress } from '../../apps/server/src/data/fetchJson';
import { cleanHtml } from '../../apps/server/src/sanitize';

let server: Server;
let port = 0;
let hits = 0;
beforeAll(async () => {
  server = createServer((req, res) => {
    hits++;
    if (req.url === '/redirect') return res.writeHead(302, { location: '/ok' }).end();
    if (req.url === '/big') return res.end(JSON.stringify('x'.repeat(4 * 1024 * 1024)));
    res.end(JSON.stringify({ data: [{ nom: 'A' }], cle: req.headers['x-cle'] }));
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  port = (server.address() as AddressInfo).port;
});
afterAll(() => server.close());

describe('API externes', () => {
  it('reconnaît les adresses privées', () => {
    for (const ip of ['127.0.0.1', '10.0.0.1', '192.168.1.1', '172.16.0.1', '169.254.169.254', '::1', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1', '0.0.0.0', '100.64.0.1']) expect(isPublicAddress(ip), ip).toBe(false);
    for (const ip of ['1.1.1.1', '2606:4700:4700::1111']) expect(isPublicAddress(ip), ip).toBe(true);
  });
  it('bloque le réseau local, par IP comme par nom', async () => {
    const before = hits;
    for (const host of ['127.0.0.1', 'localhost', '[::1]', '2130706433', '0x7f.1']) await expect(fetchJson({ url: `http://${host}:${port}/ok`, headers: [] }, []), host).rejects.toThrow();
    expect(hits).toBe(before);
  });
  it('accepte un serveur local autorisé et envoie les en-têtes', async () => {
    expect(await fetchJson({ url: `http://127.0.0.1:${port}/ok`, headers: [{ name: 'X-Cle', value: 's' }] }, ['127.0.0.1'])).toEqual({ data: [{ nom: 'A' }], cle: 's' });
  });
  it('refuse les redirections et les réponses énormes', async () => {
    await expect(fetchJson({ url: `http://127.0.0.1:${port}/redirect`, headers: [] }, ['127.0.0.1'])).rejects.toThrow(/redirige/);
    await expect(fetchJson({ url: `http://127.0.0.1:${port}/big`, headers: [] }, ['127.0.0.1'])).rejects.toThrow(/volumineuse/);
  });
});

describe('liaison de données', () => {
  const rows = [{ n: 10, v: { t: 'Zoé' } }, { n: 9, v: { t: 'Éric' } }, { n: 100, v: { t: 'Dan' } }];
  const bind = (o: object) => zBinding.parse({ kind: 'api', sourceId: 'x', ...o });
  it('filtre et trie nombres et accents', () => {
    expect(applyFilters(rows, bind({ sort: { field: 'n', dir: 'asc' } })).map((r) => r.n)).toEqual([9, 10, 100]);
    expect(applyFilters(rows, bind({ sort: { field: 'v.t', dir: 'asc' } })).map((r) => getPath(r, 'v.t'))).toEqual(['Dan', 'Éric', 'Zoé']);
    expect(applyFilters(rows, bind({ filters: [{ field: 'n', op: 'gt', value: '9' }], limit: 1 }))).toHaveLength(1);
  });
  it('chemins', () => {
    expect(getPath({ a: { b: 1 } }, 'a.b')).toBe(1);
    expect(getPath({}, 'constructor.name')).toBeUndefined();
    expect(fieldPaths(rows)).toEqual(['n', 'v.t']);
  });
});

it('nettoie le HTML', () => {
  const out = cleanHtml('<p onclick="x">a<script>alert(1)</script><a href="javascript:x">b</a><img src=x onerror=y><iframe></iframe><a href="/ok" target="_blank">c</a></p>');
  expect(out).not.toMatch(/script|onclick|onerror|iframe/);
  expect(out).toContain('rel="noopener noreferrer"');
});

describe('source d’API lente ou en panne', () => {
  let mode: 'ok' | 'slow' | 'down' = 'ok';
  let calls = 0;
  let api: Server;
  let url = '';
  beforeAll(async () => {
    api = createServer((_req, res) => {
      calls++;
      if (mode === 'down') return res.writeHead(500).end();
      setTimeout(() => res.end(JSON.stringify({ data: [{ nom: `appel ${calls}` }] })), mode === 'slow' ? 1500 : 0);
    });
    await new Promise<void>((r) => api.listen(0, '127.0.0.1', r));
    url = `http://127.0.0.1:${(api.address() as AddressInfo).port}/`;
  });
  afterAll(() => {
    vi.useRealTimers();
    api.close();
  });

  it('sert les données précédentes sans attendre, et ne rappelle pas tout de suite après un échec', async () => {
    const source = { _id: 's1', name: 'Essai', url, headers: [], itemsPath: 'data', cacheSeconds: 0, updatedAt: '1' };
    const warnings: string[] = [];
    const service = createDataService({ dataSources: { findOne: async () => source } } as never, ['127.0.0.1'], (m) => warnings.push(m));
    const block = { id: 'b', type: 'accordion', binding: zBinding.parse({ kind: 'api', sourceId: 's1', map: { question: 'nom' } }) };
    const titles = async () => (await service.resolveAll([block])).b!.map((r) => r.question);

    expect(await titles()).toEqual(['appel 1']);
    mode = 'slow';
    const start = Date.now();
    expect(await titles()).toEqual(['appel 1']);
    expect(Date.now() - start).toBeLessThan(1200);
    await new Promise((r) => setTimeout(r, 1200));

    mode = 'down';
    expect(await titles()).toEqual(['appel 2']);
    expect(await titles()).toEqual(['appel 2']);
    expect(calls).toBe(3);
    expect(warnings).toHaveLength(1);

    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() + FAILURE_PAUSE + 1);
    await titles();
    expect(calls).toBe(4);
  });
});
