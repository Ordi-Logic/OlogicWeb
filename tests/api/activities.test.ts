import { createHash } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { solves } from '../../apps/server/src/captcha';
import type { Mail } from '../../apps/server/src/mail';
import { startApp, type TestApp } from './helpers';

let t: TestApp;
let member: Awaited<ReturnType<TestApp['addUser']>>;
const sent: Mail[] = [];
beforeAll(async () => {
  t = await startApp({ PUBLIC_URL: 'https://exemple.test' }, true, undefined, async (mail) => void sent.push(mail));
  member = await t.addUser('membre');
});
afterAll(() => t.stop());
beforeEach(() => void (sent.length = 0));

const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
const create = async (values: Record<string, unknown> = {}) => {
  const r = await t.admin('POST', '/api/activities', { title: 'Sortie', date: day(10), access: 'public', ...values });
  expect(r.status).toBe(200);
  return r.body._id as string;
};
const list = async (id: string) => (await t.admin('GET', `/api/activities/${id}/registrations`)).body as { _id: string; email: string; status: string }[];
let address = 0;
/** Envoi d'un visiteur : chaque demande vient d'une autre adresse IP, à cause de la limite de débit. */
const visit = async (url: string, fields: Record<string, string>, accept = 'application/json') => {
  const res = await t.app.inject({ method: 'POST', url, payload: new URLSearchParams(fields).toString(), remoteAddress: `10.0.0.${++address}`, headers: { 'content-type': 'application/x-www-form-urlencoded', accept } });
  return { status: res.statusCode, body: res.body };
};
const answer = async (id: string) => {
  const task = (await t.app.inject({ url: `/activite/${id}/captcha`, remoteAddress: `10.1.0.${++address}` })).json() as { id: string };
  let n = 0;
  while (!solves(task.id, String(n))) n++;
  return `${task.id}:${n}`;
};
const signup = async (id: string, email: string) => visit(`/activite/${id}`, { name: email.split('@')[0], email, _captcha: await answer(id) });
const tokenFrom = (mail: Mail) => /jeton=([\w-]+)/.exec(mail.text)![1];

describe('inscription d’un visiteur', () => {
  it('remplit les places puis la liste d’attente, sans doublon', async () => {
    const id = await create({ capacity: 1 });
    expect((await signup(id, 'a@exemple.test')).body).toContain('Inscription enregistrée.');
    expect((await signup(id, 'b@exemple.test')).body).toContain('liste d’attente');
    // Une adresse connue reçoit la même réponse qu'une nouvelle.
    expect((await signup(id, 'a@exemple.test')).body).toContain('liste d’attente');
    expect((await list(id)).map((r) => [r.email, r.status])).toEqual([['a@exemple.test', 'confirmed'], ['b@exemple.test', 'waiting']]);
    await expect.poll(() => sent.map((m) => m.to).sort()).toEqual(['a@exemple.test', 'a@exemple.test', 'b@exemple.test']);
    expect(sent.find((m) => m.to === 'a@exemple.test')!.text).toContain(`https://exemple.test/activite/${id}`);
    expect((await t.admin('GET', '/api/registrations/counts')).body[id]).toEqual({ confirmed: 1, waiting: 1 });
  });

  it('ne donne jamais la même place deux fois', async () => {
    const id = await create({ capacity: 2 });
    const tasks = await Promise.all([1, 2, 3, 4, 5].map(() => answer(id)));
    await Promise.all(tasks.map((_captcha, i) => visit(`/activite/${id}`, { name: 'X', email: `p${i}@exemple.test`, _captcha })));
    expect((await list(id)).filter((r) => r.status === 'confirmed')).toHaveLength(2);
  });

  it('exige le captcha, un courriel valide et ignore le champ piège', async () => {
    const id = await create();
    expect((await visit(`/activite/${id}`, { name: 'A', email: 'a@exemple.test' })).status).toBe(400);
    expect((await visit(`/activite/${id}`, { name: 'A', email: 'pas-une-adresse', _captcha: await answer(id) })).status).toBe(400);
    expect((await visit(`/activite/${id}`, { name: 'A', email: 'a@exemple.test', _site_web: 'x' })).status).toBe(200);
    expect(await list(id)).toEqual([]);
  });

  it('refuse les activités réservées aux membres, fermées ou échues', async () => {
    expect((await signup(await create({ access: 'members' }), 'a@exemple.test')).status).toBe(401);
    expect((await signup(await create({ open: false }), 'a@exemple.test')).status).toBe(409);
    expect((await signup(await create({ deadline: day(-2) }), 'a@exemple.test')).status).toBe(409);
    expect((await signup(await create({ date: day(-2) }), 'a@exemple.test')).status).toBe(409);
  });

  it('n’annonce la fermeture que si le dernier jour d’inscription est passé', async () => {
    const page = async (values: Record<string, unknown>) => (await t.anon('GET', `/activite/${await create({ capacity: 5, ...values })}`)).body as string;
    const none = await page({ open: false });
    expect(none).not.toContain('Les inscriptions sont fermées.');
    expect(none).not.toContain('Places disponibles');
    expect(await page({ deadline: day(-2) })).toContain('Les inscriptions sont fermées.');
  });

  it('annule par le lien reçu, après confirmation, et promeut la personne suivante', async () => {
    const id = await create({ capacity: 1 });
    await signup(id, 'a@exemple.test');
    await expect.poll(() => sent.length).toBe(1);
    const jeton = tokenFrom(sent[0]);
    await signup(id, 'b@exemple.test');
    await expect.poll(() => sent.length).toBe(2);
    sent.length = 0;
    // La visite du lien seule n'annule rien.
    expect((await t.anon('GET', `/activite/annuler?jeton=${jeton}`)).status).toBe(200);
    expect(await list(id)).toHaveLength(2);
    expect((await visit('/activite/annuler', { jeton }, 'text/html')).status).toBe(200);
    expect((await visit('/activite/annuler', { jeton }, 'text/html')).status).toBe(410);
    expect((await list(id)).map((r) => [r.email, r.status])).toEqual([['b@exemple.test', 'confirmed']]);
    await expect.poll(() => sent.map((m) => m.to)).toEqual(['b@exemple.test']);
    expect(sent[0].subject).toContain('Une place s’est libérée');
    const stored = (await t.store.registrations.findOne({ activityId: id }))!;
    expect(stored.token).toBe(createHash('sha256').update(tokenFrom(sent[0])).digest('hex'));
  });
});

describe('inscription d’un membre', () => {
  it('s’inscrit et annule sans JavaScript', async () => {
    const id = await create({ access: 'members', capacity: 3 });
    expect((await t.anon('GET', `/activite/${id}`)).body).toContain('Connectez-vous pour vous inscrire.');
    expect((await member('POST', `/activite/${id}`)).status).toBe(303);
    expect((await member('POST', `/activite/${id}`)).status).toBe(303);
    expect(await list(id)).toMatchObject([{ email: 'membre@test.ca', status: 'confirmed' }]);
    expect((await member('GET', `/activite/${id}`)).body).toContain('Annuler mon inscription');
    expect((await member('POST', `/activite/${id}/annuler`)).status).toBe(303);
    expect(await list(id)).toEqual([]);
  });
});

describe('téléphone, note et nombre de personnes', () => {
  const join = async (id: string, name: string, extra: Record<string, string>) => visit(`/activite/${id}`, { name, email: `${name}@exemple.test`, _captcha: await answer(id), ...extra });
  const statuses = async (id: string) => (await list(id)).map((r) => r.status);

  it('compte les personnes et ne divise pas un groupe', async () => {
    const id = await create({ capacity: 5, maxPersons: 4 });
    expect((await t.anon('GET', `/activite/${id}`)).body).toContain('name="persons"');
    await join(id, 'a', { persons: '3', phone: '450 555-1234', note: 'Allergie' });
    // Deux places libres : le groupe de trois attend, celui de deux passe.
    await join(id, 'b', { persons: '3' });
    await join(id, 'c', { persons: '2' });
    expect(await statuses(id)).toEqual(['confirmed', 'waiting', 'confirmed']);
    expect((await list(id))[0]).toMatchObject({ persons: 3, phone: '450 555-1234', note: 'Allergie' });
    expect((await t.admin('GET', '/api/registrations/counts')).body[id]).toEqual({ confirmed: 5, waiting: 3 });
    expect((await t.admin('GET', `/api/activities/${id}/registrations.csv`)).body).toContain('"450 555-1234";"3";"Allergie"');
    // Deux places libérées ne suffisent pas au groupe en attente; trois, oui.
    await t.admin('DELETE', `/api/registrations/${(await list(id))[2]._id}`);
    expect(await statuses(id)).toEqual(['confirmed', 'waiting']);
    await t.admin('DELETE', `/api/registrations/${(await list(id))[0]._id}`);
    expect(await statuses(id)).toEqual(['confirmed']);
  });

  it('refuse un nombre hors limite ou un téléphone invalide', async () => {
    const id = await create({ capacity: 2, maxPersons: 4 });
    for (const extra of [{ persons: '3' }, { persons: '0' }, { persons: '1.5' }, { phone: 'abc' }, { note: 'x'.repeat(1001) }] as Record<string, string>[]) expect((await join(id, 'a', extra)).status).toBe(400);
    const single = await create();
    expect((await t.anon('GET', `/activite/${single}`)).body).not.toContain('name="persons"');
    expect((await join(single, 'a', { persons: '2' })).status).toBe(400);
    expect(await list(id)).toEqual([]);
  });

  it('les demande aussi à un membre', async () => {
    const id = await create({ access: 'members', maxPersons: 3 });
    expect((await member('GET', `/activite/${id}`)).body).toContain('name="note"');
    expect((await member('POST', `/activite/${id}`, { persons: '9' })).status).toBe(400);
    expect((await member('POST', `/activite/${id}`, { persons: '3', phone: '819 555-0000', note: 'Végétarien' })).status).toBe(303);
    expect(await list(id)).toMatchObject([{ email: 'membre@test.ca', persons: 3, phone: '819 555-0000', note: 'Végétarien' }]);
    expect((await member('GET', `/activite/${id}`)).body).toContain('Nombre de personnes : 3');
  });

  it('propose le nom du compte à un membre, qui peut le changer', async () => {
    const id = await create({ access: 'members' });
    expect((await member('GET', `/activite/${id}`)).body).toMatch(/name="name"[^>]*value="[^"]+"/);
    expect((await member('POST', `/activite/${id}`, { name: ' ' })).status).toBe(400);
    expect((await member('POST', `/activite/${id}`, { name: 'Camille Roy' })).status).toBe(303);
    expect(await list(id)).toMatchObject([{ email: 'membre@test.ca', name: 'Camille Roy' }]);
  });
});

describe('administration', () => {
  it('promeut quand des places sont ajoutées ou un inscrit retiré', async () => {
    const id = await create({ capacity: 1 });
    for (const name of ['a', 'b', 'c']) await signup(id, `${name}@exemple.test`);
    const activity = (await t.admin('GET', `/api/activities/${id}`)).body;
    await t.admin('PUT', `/api/activities/${id}`, { ...activity, capacity: 2 });
    expect((await list(id)).map((r) => r.status)).toEqual(['confirmed', 'confirmed', 'waiting']);
    await t.admin('DELETE', `/api/registrations/${(await list(id))[0]._id}`);
    expect((await list(id)).map((r) => r.status)).toEqual(['confirmed', 'confirmed']);
  });

  it('exporte en CSV sans formule, et efface les inscriptions avec l’activité', async () => {
    const id = await create();
    await visit(`/activite/${id}`, { name: '=1+1', email: 'f@exemple.test', _captcha: await answer(id) });
    const csv = (await t.admin('GET', `/api/activities/${id}/registrations.csv`)).body;
    expect(csv).toContain(`"'=1+1";"f@exemple.test";"";"1";"";"Confirmée"`);
    expect((await t.admin('DELETE', `/api/activities/${id}`)).status).toBe(200);
    expect(await t.store.registrations.countDocuments({ activityId: id })).toBe(0);
  });

  it('protège les inscrits et leurs jetons', async () => {
    const id = await create();
    const reader = await t.addUser('lecture');
    for (const url of [`/api/activities/${id}/registrations`, `/api/activities/${id}/registrations.csv`]) {
      expect((await reader('GET', url)).status).toBe(403);
      expect((await member('GET', url)).status).toBe(403);
    }
    await signup(id, 'z@exemple.test');
    const browsed = await t.admin('GET', '/api/browser/collections/registrations');
    expect(JSON.stringify(browsed.body)).not.toMatch(/"token":"[0-9a-f]{64}"/);
  });
});

it('affiche les activités dans l’agenda avec un lien d’inscription', async () => {
  const id = await create({ title: 'Camp d’été', capacity: 1 });
  const page = (await t.admin('POST', '/api/pages', { title: 'Agenda', slug: 'activites' })).body;
  const block = { id: 'e', type: 'events', props: { source: 'activities', limit: 100 }, layout: { desktop: { col: 1, span: 12, row: 1, rowSpan: 1 } } };
  page.draft.layout = { sections: [{ id: 's', blocks: [block] }] };
  const saved = (await t.admin('PUT', `/api/pages/${page._id}`, { version: page.version, slug: page.slug, draft: page.draft })).body;
  expect((await t.admin('POST', `/api/pages/${page._id}/publish`, { version: saved.version })).status).toBe(200);
  expect((await t.anon('GET', '/activites')).body).toContain(`href="/activite/${id}"`);
  await signup(id, 'a@exemple.test');
  expect((await t.anon('GET', '/activites')).body).toContain('Complet : liste d’attente');
});


describe('champs ajoutés à l’inscription', () => {
  const fields = [
    { id: 'f1', name: 'note', type: 'select', label: 'Repas', required: true, options: ['Viande', 'Végé'] },
    { id: 'f2', name: 'jours', type: 'checkboxes', label: 'Jours', options: ['Samedi', 'Dimanche'] },
  ];

  it('les affiche, les valide et garde les réponses sans écraser les champs fixes', async () => {
    const id = await create({ fields });
    const page = await t.app.inject({ url: `/activite/${id}` });
    expect(page.body).toContain('name="q_note"');
    const send = async (extra: Record<string, string>) => visit(`/activite/${id}`, { name: 'A', email: 'champs@exemple.test', note: 'Allergie', _captcha: await answer(id), ...extra });
    const refused = await send({});
    expect(refused.status).toBe(400);
    expect(refused.body).toContain('Repas : Ce champ est requis.');
    expect((await send({ q_note: 'Poisson' })).status).toBe(400);
    expect((await send({ q_note: 'Végé', q_jours: 'Samedi' })).status).toBe(200);
    expect((await list(id))[0]).toMatchObject({ note: 'Allergie', answers: { note: 'Végé', jours: ['Samedi'] } });
    const csv = (await t.admin('GET', `/api/activities/${id}/registrations.csv`)).body as string;
    expect(csv).toContain('"Note";"Repas";"Jours";"Statut"');
    expect(csv).toContain('"Allergie";"Végé";"Samedi"');
  });
});

describe('carte de la page d’une activité', () => {
  const asked: string[] = [];
  let down = false;
  const nominatim: typeof fetch = async (input) => {
    const query = new URL(String(input)).searchParams.get('q')!;
    asked.push(query);
    if (down) throw new Error('panne');
    return Response.json(query.includes('Principale') ? [{ lat: '45.4001', lon: '-72.7333' }] : []);
  };
  const start = (env: Record<string, string> = {}) => startApp(env, true, undefined, undefined, undefined, undefined, undefined, undefined, nominatim);
  const add = async (app: TestApp, place: string, values: Record<string, unknown> = {}) => (await app.admin('POST', '/api/activities', { title: 'Sortie', date: day(10), place, ...values })).body._id as string;
  const page = async (app: TestApp, id: string) => {
    const r = await app.anon('GET', `/activite/${id}`);
    expect(r.status).toBe(200);
    return r.body as string;
  };
  beforeEach(() => {
    asked.length = 0;
    down = false;
  });

  it('la propose quand le lieu est reconnu, sans redemander la position', async () => {
    const app = await start();
    const id = await add(app, '10 rue Principale, Granby');
    const first = await page(app, id);
    expect(first).toContain('data-embed="https://www.openstreetmap.org/export/embed.html?bbox=');
    expect(first).toContain('marker=45.4001,-72.7333');
    expect(await page(app, id)).toContain('Itinéraire');
    expect(asked).toEqual(['10 rue Principale, Granby']);
    await app.stop();
  });

  it('la masque quand le lieu est introuvable, et s’en souvient', async () => {
    const app = await start();
    const id = await add(app, 'Nulle part');
    expect(await page(app, id)).not.toContain('ol-map-show"');
    expect(await page(app, id)).not.toContain('ol-map-show"');
    expect(asked).toEqual(['Nulle part']);
    await app.stop();
  });

  it('affiche la page sans carte quand OpenStreetMap ne répond pas, et fait une pause', async () => {
    const app = await start();
    down = true;
    const id = await add(app, '10 rue Principale, Granby');
    expect(await page(app, id)).not.toContain('ol-map-show"');
    down = false;
    expect(await page(app, id)).not.toContain('ol-map-show"');
    expect(asked).toHaveLength(1);
    await app.stop();
  });

  it('ne demande rien sans lieu, pour une activité terminée ou quand c’est désactivé', async () => {
    const app = await start();
    await page(app, await add(app, ''));
    await page(app, await add(app, '10 rue Principale, Granby', { date: day(-10) }));
    await app.stop();
    const off = await start({ GEOCODING: 'false' });
    expect(await page(off, await add(off, '10 rue Principale, Granby'))).not.toContain('ol-map-show"');
    await off.stop();
    expect(asked).toEqual([]);
  });
});
