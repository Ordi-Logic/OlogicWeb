import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { solves } from '../../apps/server/src/captcha';
import { startApp, type TestApp } from './helpers';

let t: TestApp;
let member: Awaited<ReturnType<TestApp['addUser']>>;
beforeAll(async () => {
  t = await startApp();
  member = await t.addUser('membre');
});
afterAll(() => t.stop());

const fields = [
  { id: 'q1', name: 'jour', type: 'radio', label: 'Quel jour?', options: ['Samedi', 'Dimanche'], required: true },
  { id: 'q2', name: 'aide', type: 'checkboxes', label: 'Aide', options: ['Repas', 'Transport'] },
  { id: 'q3', name: 'mot', type: 'textarea', label: 'Un mot' },
];
const create = async (values: Record<string, unknown> = {}) => {
  const r = await t.admin('POST', '/api/polls', { name: 'Sortie', fields, access: 'public', ...values });
  expect(r.status).toBe(200);
  return r.body as { _id: string; fields: typeof fields };
};
let address = 0;
const ip = () => `10.2.${Math.floor(++address / 250)}.${address % 250}`;
const send = async (id: string, payload: string, cookie = '', accept = 'application/json') => {
  const res = await t.app.inject({ method: 'POST', url: `/sondages/${id}`, payload, remoteAddress: ip(), headers: { 'content-type': 'application/x-www-form-urlencoded', accept, ...(cookie && { cookie }) } });
  return { status: res.statusCode, body: res.body, cookie: String(res.headers['set-cookie'] ?? '').split(';')[0] };
};
const captcha = async (id: string) => {
  const task = (await t.app.inject({ url: `/sondages/${id}/captcha`, remoteAddress: ip() })).json() as { id: string };
  let n = 0;
  while (!solves(task.id, String(n))) n++;
  return `&_captcha=${task.id}:${n}`;
};
const visit = async (id: string, answers = 'jour=Samedi', cookie = '') => send(id, answers + (await captcha(id)), cookie);
const page = async (id: string, cookie = '') => (await t.app.inject({ url: `/sondages/${id}`, headers: cookie ? { cookie } : {} })).body;
const total = async (id: string) => (await t.admin('GET', `/api/polls/${id}/results`)).body.total as number;
/** Envoi d'un membre connecté, avec son témoin de session. */
const memberPage = async (id: string) => (await member('GET', `/sondages/${id}`)).body as string;
const memberVote = (id: string, values: Record<string, unknown> = { jour: 'Dimanche' }) => member('POST', `/sondages/${id}`, values);

describe('vote d’un visiteur', () => {
  it('exige le captcha, vérifie les réponses et ignore le champ piège', async () => {
    const { _id } = await create();
    expect((await send(_id, 'jour=Samedi')).body).toContain('anti-robot');
    expect((await visit(_id, 'jour=Lundi')).status).toBe(400);
    expect((await visit(_id, 'mot=')).status).toBe(400);
    expect((await send(_id, 'jour=Samedi&_site_web=x')).status).toBe(200);
    expect(await total(_id)).toBe(0);
  });

  it('compte un vote par navigateur et montre les résultats ensuite, sans le texte libre', async () => {
    const { _id } = await create();
    expect(await page(_id)).not.toContain('class="ol-poll-bar"');
    const first = await visit(_id, 'jour=Samedi&aide=Repas&aide=Transport&mot=Secret123');
    expect(first.status).toBe(200);
    expect(first.cookie).toMatch(new RegExp(`^ol_poll_${_id}=`));
    expect((await visit(_id, 'jour=Samedi', first.cookie)).status).toBe(409);
    const after = await page(_id, first.cookie);
    expect(after).toContain('100 % (1)');
    expect(after).not.toContain('Secret123');
    expect(after).not.toContain('<form class="ol-form"');
    // Un témoin inventé ne donne pas accès aux résultats.
    expect(await page(_id, `ol_poll_${_id}=faux`)).not.toContain('class="ol-poll-bar"');
    expect((await t.admin('GET', `/api/polls/${_id}/results`)).body).toMatchObject({ total: 1, counts: { jour: [1, 0], aide: [1, 1] }, texts: { mot: ['Secret123'] } });
  });

  it('suit la règle d’affichage des résultats', async () => {
    const never = await create({ results: 'never' });
    const { cookie } = await visit(never._id);
    expect(await page(never._id, cookie)).not.toContain('class="ol-poll-bar"');

    const closed = await create({ results: 'closed' });
    const voted = await visit(closed._id);
    expect(await page(closed._id, voted.cookie)).not.toContain('class="ol-poll-bar"');
    await t.admin('PUT', `/api/polls/${closed._id}`, { ...closed, name: 'Sortie', access: 'public', results: 'closed', open: false });
    expect(await page(closed._id)).toContain('class="ol-poll-bar"');
    expect((await visit(closed._id)).status).toBe(409);
  });

  it('refuse le vote après le dernier jour', async () => {
    const { _id } = await create({ closesOn: '2000-01-01' });
    expect((await visit(_id)).status).toBe(409);
    expect(await page(_id)).toContain('Ce sondage est terminé.');
  });
});

describe('sondage des membres', () => {
  it('demande de se connecter', async () => {
    const { _id } = await create({ access: 'members', open: true });
    expect(await page(_id)).toContain('Connectez-vous pour voter.');
    expect((await visit(_id)).status).toBe(401);
  });

  it('compte un seul vote par compte, même envoyés en même temps', async () => {
    const { _id } = await create({ access: 'members' });
    const results = await Promise.all([1, 2, 3].map(() => memberVote(_id)));
    expect(results.map((r) => r.status).filter((s) => s === 303)).toHaveLength(3);
    expect(await total(_id)).toBe(1);
    expect(await memberPage(_id)).toContain('100 % (1)');
    const stored = await t.store.pollVotes.find({ pollId: _id }).toArray();
    expect(Object.keys(stored[0]).sort()).toEqual(['_id', 'createdAt', 'pollId', 'values']);
  });

  it('réserve aussi un sondage public publié seulement dans une page réservée', async () => {
    const { _id } = await create();
    const created = (await t.admin('POST', '/api/pages', { title: 'Vote', slug: 'vote-reserve' })).body;
    created.draft.visibility = 'members';
    created.draft.layout = { sections: [{ id: 's', blocks: [{ id: 'b', type: 'poll', props: { pollId: _id }, layout: { desktop: { col: 1, span: 12, row: 1, rowSpan: 1 } } }] }] };
    const saved = (await t.admin('PUT', `/api/pages/${created._id}`, { version: created.version, slug: created.slug, draft: created.draft })).body;
    expect((await t.admin('POST', `/api/pages/${created._id}/publish`, { version: saved.version })).status).toBe(200);
    expect((await visit(_id)).status).toBe(401);
    expect(await page(_id)).toContain('Connectez-vous pour voter.');
    expect((await member('GET', '/vote-reserve')).body).toContain('class="ol-poll"');
  });
});

describe('administration', () => {
  it('protège les questions déjà votées jusqu’à la remise à zéro', async () => {
    const poll = await create();
    const { cookie } = await visit(poll._id);
    const save = async (list: unknown) => (await t.admin('PUT', `/api/polls/${poll._id}`, { name: 'Sortie', access: 'public', fields: list })).status;
    expect(await save([{ ...fields[0], options: ['Samedi'] }, fields[1], fields[2]])).toBe(409);
    expect(await save([fields[1], fields[2]])).toBe(409);
    expect(await save([{ ...fields[0], label: 'Quand?', options: ['Samedi', 'Dimanche', 'Lundi'] }, fields[1], fields[2]])).toBe(200);
    expect((await t.admin('GET', '/api/polls/counts')).body[poll._id]).toBe(1);
    expect((await t.admin('DELETE', `/api/polls/${poll._id}/votes`)).body).toEqual({ deleted: 1 });
    expect(await save([fields[1]])).toBe(200);
    expect(await page(poll._id, cookie)).toContain('<form class="ol-form"');
  });

  it('exporte en CSV et supprime les votes avec le sondage', async () => {
    const { _id } = await create();
    await visit(_id, 'jour=Samedi&mot=bonjour');
    const csv = (await t.admin('GET', `/api/polls/${_id}/votes.csv`)).body as string;
    expect(csv).toContain('Quel jour?');
    expect(csv).toContain('bonjour');
    expect((await t.admin('DELETE', `/api/polls/${_id}`)).status).toBe(200);
    expect(await t.store.pollVotes.countDocuments({ pollId: _id })).toBe(0);
  });

  it('refuse les questions non permises et réserve les résultats', async () => {
    expect((await t.admin('POST', '/api/polls', { name: 'x', fields: [{ id: 'a', name: 'a', type: 'email', label: 'A' }] })).status).toBe(400);
    expect((await t.admin('POST', '/api/polls', { name: 'x', fields: [{ id: 'a', name: 'a', type: 'radio', label: 'A' }] })).status).toBe(400);
    const { _id } = await create();
    expect((await member('GET', `/api/polls/${_id}/results`)).status).toBe(403);
    expect((await t.anon('GET', `/api/polls/${_id}/results`)).status).toBe(401);
  });
});
