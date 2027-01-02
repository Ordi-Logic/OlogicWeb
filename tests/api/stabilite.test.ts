// Cas concurrents et pannes partielles : rien ne se perd, et ce qui échoue laisse une trace.
import sharp from 'sharp';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { shutdown } from '../../apps/server/src/shutdown';
import { readFile, saveMedia } from '../../apps/server/src/routes/media';
import { fakeAi } from '../ai-fake';
import { PASSWORD, startApp, type TestApp } from './helpers';

const ai = fakeAi();
let t: TestApp;
let cookie: string;
const logged: string[] = [];

beforeAll(async () => {
  t = await startApp({ PUBLIC_URL: 'https://site.test' }, true, undefined, undefined, undefined, undefined, ai.fetch, { level: 'error', stream: { write: (line: string) => void logged.push(line) } });
  const res = await t.app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: 'admin@test.ca', password: PASSWORD } });
  cookie = String([res.headers['set-cookie']].flat()[0]).split(';')[0]!;
});
afterAll(() => t.stop());
afterEach(() => vi.restoreAllMocks());

/** Retient le premier appel d'une méthode jusqu'à `release`; `reached` se résout quand il arrive. */
function hold<T extends object>(target: T, method: keyof T & string) {
  const original = (target[method] as (...args: unknown[]) => Promise<unknown>).bind(target);
  let release!: () => void;
  let arrived!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const reached = new Promise<void>((r) => (arrived = r));
  let first = true;
  vi.spyOn(target, method as never).mockImplementation((async (...args: unknown[]) => {
    if (first) {
      first = false;
      arrived();
      await gate;
    }
    return original(...args);
  }) as never);
  return { reached, release };
}
const pause = () => new Promise((r) => setTimeout(r, 300));

describe('boutique', () => {
  const post = (url: string, fields: Record<string, string>, jar: string) =>
    t.app.inject({ method: 'POST', url, payload: new URLSearchParams(fields).toString(), headers: { 'content-type': 'application/x-www-form-urlencoded', cookie: jar } });

  it('un ajout en cours ne recrée pas le panier déjà commandé', async () => {
    await t.admin('PUT', '/api/shop/settings', { offlineMethods: [{ id: 'interac', label: 'Virement', instructions: '' }] });
    const product = (await t.admin('POST', '/api/products', { name: 'Tasse', price: 2000, status: 'published', shippable: false })).body;
    const added = await post(`/boutique/produit/${product.slug}`, { qty: '1' }, cookie);
    expect(added.statusCode, added.body).toBe(303);
    const jar = `${cookie}; ol_cart=${added.cookies.find((c) => c.name === 'ol_cart')!.value}`;

    const slow = hold(t.store.carts, 'replaceOne');
    const second = post(`/boutique/produit/${product.slug}`, { qty: '1' }, jar).then((r) => r);
    await slow.reached;
    const ordered = post('/boutique/commander', { name: 'Ada', email: 'ada@test.ca', payment: 'offline:interac' }, jar).then((r) => r);
    await pause();
    slow.release();
    await second;
    const res = await ordered;
    expect(res.statusCode, res.body).toBe(303);
    expect(await t.store.carts.countDocuments()).toBe(0);
    // Les deux ajouts identiques sont regroupés : la commande compte les deux.
    expect((await t.store.orders.findOne({}))!.lines).toMatchObject([{ qty: 2 }]);
  });
});

describe('import', () => {
  /** Fait échouer l'écriture des menus, `times` fois. */
  function breakMenus(times: number) {
    const collection = t.store.collection.bind(t.store);
    let left = times;
    vi.spyOn(t.store, 'collection').mockImplementation(((name: string) => {
      const real = collection(name);
      if (name !== 'menus') return real;
      return new Proxy(real, {
        get: (target, key) => {
          if (key === 'replaceOne' && left > 0) return async () => { left--; throw new Error('disque plein'); };
          const value = Reflect.get(target, key) as unknown;
          return typeof value === 'function' ? value.bind(target) : value;
        },
      });
    }) as never);
  }
  const exported = async () => (await t.admin('GET', '/api/export?scope=site')).body;

  it('rétablit l’état précédent et note la cause', async () => {
    const file = await exported();
    const before = await t.store.menus.countDocuments();
    breakMenus(1);
    logged.length = 0;
    const res = await t.admin('POST', '/api/import', { file, mode: 'replace' });
    expect(res.status).toBe(500);
    expect(res.body.error).toContain('a été rétabli : disque plein');
    expect(await t.store.menus.countDocuments()).toBe(before);
    expect(logged.join('')).toContain('disque plein');
  });

  it('dit que le retour en arrière a échoué et quoi faire', async () => {
    const file = await exported();
    breakMenus(Infinity);
    logged.length = 0;
    const res = await t.admin('POST', '/api/import', { file, mode: 'replace' });
    expect(res.status).toBe(500);
    expect(res.body.error).toContain('n\'a pas pu être rétabli');
    expect(res.body.error).toContain('Restaurez la dernière sauvegarde');
    expect(logged.join('')).toContain(res.body.details.backupId);
    vi.restoreAllMocks();
    expect((await t.admin('POST', `/api/backups/${res.body.details.backupId}/restore`)).status).toBe(200);
    expect(await t.store.menus.countDocuments()).toBeGreaterThan(0);
  });

  it('restaure une sauvegarde qui contient un document refusé par les règles actuelles', async () => {
    const page = (await t.admin('POST', '/api/pages', { title: 'Ancienne' })).body;
    const layout = { sections: [{ id: 's1', template: '12', blocks: [{ id: 'b1', type: 'bloc-disparu', props: {} }] }] };
    await t.store.pages.updateOne({ _id: page._id }, { $set: { draft: { ...page.draft, layout } as never } });
    const { _id } = (await t.admin('POST', '/api/backups')).body;
    await t.store.pages.deleteOne({ _id: page._id });
    const res = await t.admin('POST', `/api/backups/${_id}/restore`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect((await t.store.pages.findOne({ _id: page._id }))!.draft.layout.sections[0]!.blocks[0]!.type).toBe('bloc-disparu');
    // Un fichier importé, lui, reste validé.
    const file = (await t.admin('GET', `/api/backups/${_id}`)).body;
    expect((await t.admin('POST', '/api/import/preview', file)).status).toBe(400);
    await t.store.pages.deleteOne({ _id: page._id });
  });
});

describe('export', () => {
  it('refuse tôt des médias trop lourds pour un fichier JSON', async () => {
    vi.spyOn(t.store.media, 'find').mockReturnValue({ toArray: async () => [{ _id: 'g', filename: 'g.zip', length: 201 * 1024 * 1024, uploadDate: new Date() }] } as never);
    const res = await t.admin('GET', '/api/export?scope=site&media=1');
    expect(res.status).toBe(413);
    expect(res.body.error).toContain('200 Mo');
  });
});

describe('pages publiques', () => {
  const html = { accept: 'text/html,application/xhtml+xml' };

  it('répond à un navigateur par une page, et à un programme par du JSON', async () => {
    const page = await t.app.inject({ method: 'GET', url: '/boutique/commande/inconnu', headers: html });
    expect(page.statusCode).toBe(404);
    expect(page.headers['content-type']).toContain('text/html');
    expect(page.body).toContain('<p role="alert">Commande introuvable</p>');
    expect((await t.anon('GET', '/boutique/commande/inconnu')).body).toEqual({ error: 'Commande introuvable' });
  });

  it('explique un fichier trop gros sur la page du produit', async () => {
    const product = (await t.admin('POST', '/api/products', { name: 'Affiche', price: 100, status: 'published', fileRequests: [{ id: 'logo', label: 'Logo' }] })).body;
    const form = new FormData();
    form.set('qty', '1');
    form.set('f_logo', new Blob([new Uint8Array(16 * 1024 * 1024)]), 'gros.png');
    const encoded = new Response(form);
    const res = await t.app.inject({ method: 'POST', url: `/boutique/produit/${product.slug}`, payload: Buffer.from(await encoded.arrayBuffer()), headers: { ...html, cookie, 'content-type': encoded.headers.get('content-type')! } });
    expect(res.statusCode).toBe(413);
    expect(res.headers['content-type']).toContain('text/html');
    expect(res.body).toContain('Fichier trop volumineux (maximum 15 Mo)');
  });
});

describe('médias', () => {
  it('le nettoyage des photos ne défait pas un remplacement', async () => {
    const photo = (r: number) => sharp({ create: { width: 8, height: 8, channels: 3, background: { r, g: 0, b: 0 } } }).jpeg().withExif({ IFD0: { Artist: 'Ada' } }).toBuffer();
    await saveMedia(t.store, 'photo1', 'photo.jpg', await photo(10));
    const replacement = await photo(250);
    const form = new FormData();
    form.set('file', new Blob([new Uint8Array(replacement)]), 'photo.jpg');
    const encoded = new Response(form);

    const slow = hold(t.store.media, 'replace');
    const cleaning = t.admin('POST', '/api/media/clean', {});
    await slow.reached;
    const replaced = t.app.inject({ method: 'PUT', url: '/api/media/photo1/content', payload: Buffer.from(await encoded.arrayBuffer()), headers: { cookie, 'content-type': encoded.headers.get('content-type')! } }).then((r) => r);
    await pause();
    slow.release();
    expect((await cleaning).status).toBe(200);
    expect((await replaced).statusCode).toBe(200);
    const stats = await sharp(await readFile(t.store.media, 'photo1')).stats();
    expect(stats.channels[0]!.mean).toBeGreaterThan(200);
  });
});

describe('IA', () => {
  it('ne supprime pas une conversation quand la demande est refusée', async () => {
    const id = (await t.admin('POST', '/api/ai/configs', { name: 'Claude', provider: 'anthropic', model: 'claude-opus-5-6', apiKey: 'sk-ant-essai' })).body._id;
    const userId = (await t.store.users.findOne({}))!._id;
    for (let i = 0; i < 30; i++) await t.store.aiChats.insertOne({ _id: `c${i}`, userId, updatedAt: `2026-01-01T00:00:${String(i).padStart(2, '0')}.000Z` } as never);
    await t.store.aiConfigs.updateOne({ _id: id }, { $set: { apiKey: 'v1.abîmée' } });
    expect((await t.admin('POST', '/api/ai/chats', { configId: id, message: 'Bonjour' })).status).toBe(409);
    expect(await t.store.aiChats.countDocuments({ userId })).toBe(30);
  });
});

describe('arrêt', () => {
  const limits = { connections: 10, app: 50, backups: 20, store: 20 };

  it('ferme le stockage même si une étape traîne ou échoue', async () => {
    const closed: string[] = [];
    const messages: string[] = [];
    const clean = await shutdown(
      {
        app: { close: () => new Promise(() => undefined), server: { closeAllConnections: () => void closed.push('connexions') } },
        backups: { stop: async () => { throw new Error('copie impossible'); } },
        store: { close: async () => void closed.push('stockage') },
      },
      (m) => messages.push(m),
      limits,
    );
    expect(clean).toBe(false);
    expect(closed).toEqual(['connexions', 'stockage']);
    expect(messages).toEqual(['Arrêt, serveur : délai dépassé', 'Arrêt, copie complète : copie impossible']);
  });
});
