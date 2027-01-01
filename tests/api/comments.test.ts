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

const access = async (comments: 'off' | 'members' | 'all') => expect((await t.admin('PUT', '/api/settings', { comments })).status).toBe(200);
let n = 0;
const create = async (values: Record<string, unknown> = {}) => {
  const r = await t.admin('POST', '/api/posts', { title: 'Nouvelles', slug: `nouvelles-${++n}`, status: 'published', ...values });
  expect(r.status).toBe(200);
  return r.body as { _id: string; slug: string };
};
let address = 0;
const ip = () => `10.3.0.${++address}`;
const send = async (slug: string, values: Record<string, string>, accept = 'application/json') => {
  const res = await t.app.inject({ method: 'POST', url: `/articles/${slug}/commentaires`, payload: new URLSearchParams(values).toString(), remoteAddress: ip(), headers: { 'content-type': 'application/x-www-form-urlencoded', accept } });
  return { status: res.statusCode, body: res.body, location: res.headers.location };
};
const captcha = async (slug: string) => {
  const task = (await t.app.inject({ url: `/articles/${slug}/commentaires/captcha`, remoteAddress: ip() })).json() as { id: string };
  let i = 0;
  while (!solves(task.id, String(i))) i++;
  return `${task.id}:${i}`;
};
const visitor = { name: 'Bob', email: 'bob@test.ca', text: 'Très bien' };
const visit = async (slug: string, values: Record<string, string> = {}) => send(slug, { ...visitor, ...values, _captcha: await captcha(slug) });
const page = async (slug: string) => (await t.app.inject({ url: `/articles/${slug}` })).body;
const list = async () => (await t.admin('GET', '/api/comments')).body as { _id: string; postId: string; status: string; name: string; text: string }[];
const of = async (postId: string) => (await list()).filter((c) => c.postId === postId);

describe('commentaires', () => {
  it('sont désactivés au départ', async () => {
    const post = await create();
    expect(await page(post.slug)).not.toContain('class="ol-comments"');
    expect((await send(post.slug, visitor)).status).toBe(403);
  });

  it('demandent un compte quand ils sont réservés aux membres', async () => {
    await access('members');
    const post = await create();
    expect(await page(post.slug)).toContain('Connectez-vous pour commenter.');
    expect((await send(post.slug, visitor)).status).toBe(401);
    const r = await member('POST', `/articles/${post.slug}/commentaires`, { text: 'Bonjour', name: 'Autre nom' });
    expect(r.status).toBe(303);
    expect(r.headers.location).toBe(`/articles/${post.slug}?envoye=commentaires#commentaires`);
    // Le nom vient du compte.
    expect(await of(post._id)).toMatchObject([{ name: 'membre', email: 'membre@test.ca', text: 'Bonjour', status: 'pending' }]);
  });

  it('vérifient le captcha, les champs et le champ piège d’un visiteur', async () => {
    await access('all');
    const post = await create();
    expect((await send(post.slug, visitor)).body).toContain('anti-robot');
    expect((await visit(post.slug, { email: 'faux' })).status).toBe(400);
    expect((await visit(post.slug, { text: ' ' })).status).toBe(400);
    expect((await visit(post.slug, { text: 'a'.repeat(3001) })).status).toBe(400);
    expect((await send(post.slug, { ...visitor, _site_web: 'x' })).status).toBe(200);
    expect(await of(post._id)).toHaveLength(0);
  });

  it('paraissent après approbation, en texte brut et sans le courriel', async () => {
    await access('all');
    const post = await create();
    expect((await visit(post.slug, { text: '<script>x</script>' })).status).toBe(200);
    expect(await page(post.slug)).not.toContain('Bob');
    const [comment] = await of(post._id);
    expect((await t.admin('POST', `/api/comments/${comment!._id}/approve`)).status).toBe(200);
    const shown = await page(post.slug);
    expect(shown).toContain('&lt;script&gt;x&lt;/script&gt;');
    expect(shown).not.toContain('<script>x');
    expect(shown).not.toContain('bob@test.ca');
    expect((await t.admin('DELETE', `/api/comments/${comment!._id}`)).status).toBe(200);
    expect(await page(post.slug)).not.toContain('<strong>Bob</strong>');
  });

  it('sont réservés à la gestion du site dans l’administration', async () => {
    expect((await member('GET', '/api/comments')).status).toBe(403);
    expect((await t.anon('GET', '/api/comments')).status).toBe(401);
  });

  it('se ferment par article, et suivent l’article', async () => {
    await access('all');
    const closed = await create({ commentsClosed: true });
    expect(await page(closed.slug)).toContain('Les commentaires sont fermés.');
    expect((await send(closed.slug, visitor)).status).toBe(403);
    const draft = await create({ status: 'draft' });
    expect((await send(draft.slug, visitor)).status).toBe(404);

    const post = await create();
    await visit(post.slug);
    await t.admin('DELETE', `/api/posts/${post._id}`);
    expect(await of(post._id)).toHaveLength(0);
    expect(await t.store.comments.countDocuments({ postId: post._id })).toBe(1);
    await t.admin('DELETE', `/api/trash/posts:${post._id}`);
    expect(await t.store.comments.countDocuments({ postId: post._id })).toBe(0);
  });
});
