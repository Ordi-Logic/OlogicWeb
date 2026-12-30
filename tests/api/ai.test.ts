import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AiChatView, AiConfigView, AiEvent } from '@ologic/shared';
import { fakeAi } from '../ai-fake';
import { startApp, type TestApp } from './helpers';

const ai = fakeAi();
let t: TestApp;
let writer: TestApp['admin'];
let reader: TestApp['admin'];
let adminConfig: string;

const KEY = 'sk-ant-secret-de-test';
const config = (extra: object = {}) => ({ name: 'Claude', provider: 'anthropic', model: 'claude-opus-5-6', apiKey: KEY, ...extra });
type Who = TestApp['admin'];
const events = (body: string) => body.split('\n\n').filter(Boolean).map((l) => JSON.parse(l.slice(6)) as AiEvent);
/** Envoie une demande et rend la conversation à la fin de la réponse. */
async function talk(who: Who, url: string, body: unknown): Promise<AiChatView> {
  const res = await who('POST', url, body);
  if (res.status !== 200) throw new Error(`${res.status} ${JSON.stringify(res.body)}`);
  const done = events(res.body as string).at(-1)!;
  if (done.type !== 'done') throw new Error(res.body as string);
  return done.chat;
}
const start = (who: Who, configId: string, message = 'Bonjour') => talk(who, '/api/ai/chats', { configId, message });
const confirm = (who: Who, chat: AiChatView, approve: boolean) => talk(who, `/api/ai/chats/${chat._id}/confirm`, { callId: chat.pending!.callId, approve });
/** Contenu des résultats d'outils envoyés au dernier appel du fournisseur. */
const toolResults = () => (ai.seen.at(-1)!.body.messages.at(-1)!.content as { content: string; is_error: boolean }[]);
const section = (text: string) => ({ blocks: [{ type: 'paragraph', props: { html: `<p>${text}</p>` } }] });

beforeAll(async () => {
  t = await startApp({ AI_ALLOW_PRIVATE_HOSTS: 'localhost:11434' }, true, undefined, undefined, undefined, undefined, ai.fetch);
  writer = await t.addUser('ecriture');
  reader = await t.addUser('lecture');
  adminConfig = (await t.admin('POST', '/api/ai/configs', config())).body._id;
});
afterAll(() => t.stop());

describe('configurations', () => {
  it('ne rend jamais la clé, chiffrée sur le disque et absente du navigateur de données', async () => {
    const list = await t.admin('GET', '/api/ai/configs');
    expect(JSON.stringify(list.body)).not.toContain(KEY);
    expect(list.body[0]).toMatchObject({ own: true, hasKey: true, readable: true });
    expect((await t.store.aiConfigs.findOne({ _id: adminConfig }))!.apiKey).not.toContain(KEY);
    for (const name of ['aiConfigs', 'aiChats', 'aiUsage']) expect((await t.admin('GET', `/api/data/collections/${name}`)).status).toBe(404);
    expect(JSON.stringify((await t.admin('GET', '/api/export?scope=all')).body)).not.toContain('aiConfigs');
  });

  it('ne sert qu’à son propriétaire tant qu’elle n’est pas partagée', async () => {
    expect((await writer('GET', '/api/ai/configs')).body).toEqual([]);
    expect((await writer('POST', '/api/ai/chats', { configId: adminConfig, message: 'x' })).status).toBe(404);
    expect((await writer('PUT', `/api/ai/configs/${adminConfig}`, config())).status).toBe(404);
    expect((await writer('DELETE', `/api/ai/configs/${adminConfig}`)).status).toBe(404);
    expect((await t.anon('GET', '/api/ai/configs')).status).toBe(401);
  });

  it('se partage sans montrer la clé, avec une limite par personne invitée', async () => {
    const id = (await t.admin('POST', '/api/ai/configs', config({ name: 'Partagée', share: { roles: ['ecriture'] }, monthlyLimit: 100 }))).body._id;
    const [seen] = (await writer('GET', '/api/ai/configs')).body as AiConfigView[];
    expect(seen).toMatchObject({ _id: id, own: false, ownerName: 'Ada', limit: 100 });
    expect(Object.keys(seen!)).not.toEqual(expect.arrayContaining(['share', 'usage', 'hasKey']));
    expect((await reader('GET', '/api/ai/configs')).body).toEqual([]);

    ai.turns.push({ text: 'Bonjour!' });
    expect((await start(writer, id)).entries.at(-1)).toEqual({ type: 'assistant', text: 'Bonjour!' });
    expect(ai.seen.at(-1)!.headers.get('authorization')).toBe(`Bearer ${KEY}`);
    const owner = ((await t.admin('GET', '/api/ai/configs')).body as AiConfigView[]).find((c) => c._id === id)!;
    expect(owner.usage).toEqual([expect.objectContaining({ name: 'ecriture', tokens: 120, requests: 1 })]);
    expect((await writer('POST', '/api/ai/chats', { configId: id, message: 'Encore' })).status).toBe(429);

    await t.admin('PUT', `/api/ai/configs/${id}`, config({ apiKey: '' }));
    expect((await writer('GET', '/api/ai/configs')).body).toEqual([]);
  });

  it('ne réutilise pas la clé pour un autre serveur et refuse le réseau privé', async () => {
    const bad = (extra: object) => t.admin('POST', '/api/ai/configs', config({ provider: 'compatible', ...extra }));
    for (const baseUrl of ['http://127.0.0.1:11434/v1', 'http://192.168.1.5/v1', 'http://localhost:9999/v1', 'http://[::1]/v1']) expect((await bad({ baseUrl })).status, baseUrl).toBe(400);
    expect((await bad({ baseUrl: 'http://localhost:11434/v1', apiKey: '' })).status).toBe(200);
    expect((await t.admin('PUT', `/api/ai/configs/${adminConfig}`, config({ provider: 'openai', apiKey: '' }))).status).toBe(400);
  });

  it('liste les modèles pour essayer une clé', async () => {
    const res = await writer('POST', '/api/ai/models', { provider: 'gemini', apiKey: 'g' });
    expect(res.body).toEqual({ models: ['modele-a', 'modele-b'] });
  });

  it('disparaît avec le compte, qui sort aussi des partages', async () => {
    const gone = (await t.admin('POST', '/api/users', { name: 'Temp', email: 'temp@test.ca', password: 'motdepasse-test', role: 'ecriture' })).body._id;
    const temp = await t.login('temp@test.ca');
    const own = (await temp('POST', '/api/ai/configs', config())).body._id;
    const id = (await t.admin('POST', '/api/ai/configs', config({ name: 'Pour Temp', share: { userIds: [gone] } }))).body._id;
    await t.admin('DELETE', `/api/users/${gone}`);
    expect(await t.store.aiConfigs.findOne({ _id: own })).toBeNull();
    expect((await t.store.aiConfigs.findOne({ _id: id }))!.share.userIds).toEqual([]);
  });
});

describe('actions', () => {
  it('crée un brouillon sans confirmation, mais demande avant de publier', async () => {
    ai.turns.push({ calls: [{ name: 'create_post', input: { title: 'Fête du village', sections: [section('Venez<script>x</script>')] } }] });
    ai.turns.push((seen) => ({ calls: [{ name: 'publish_post', input: { id: JSON.parse((seen.body.messages.at(-1)!.content as { content: string }[])[0]!.content).id } }] }));
    const chat = await start(t.admin, adminConfig, 'Écris un article');
    const post = (await t.store.posts.findOne({ title: 'Fête du village' }))!;
    expect(post).toMatchObject({ status: 'draft', slug: 'fete-du-village' });
    expect(post.layout.sections[0]!.blocks[0]!.props.html).toBe('<p>Venez</p>');
    expect(chat.pending).toMatchObject({ name: 'publish_post', summary: 'Publier l’article « Fête du village »', link: `/api/posts/${post._id}/preview` });

    ai.turns.push({ text: 'Publié.' });
    const done = await confirm(t.admin, chat, true);
    expect(done.pending).toBeNull();
    expect((await t.store.posts.findOne({ _id: post._id }))!.status).toBe('published');
    // La confirmation ne sert qu'une fois.
    expect((await t.admin('POST', `/api/ai/chats/${chat._id}/confirm`, { callId: chat.pending!.callId, approve: true })).status).toBe(409);
    // La réponse d'outil précédente reste dans l'historique, sans modification.
    expect(ai.seen.at(-1)!.body.messages.map((m) => m.role)).toEqual(['user', 'assistant', 'user', 'assistant', 'user']);
  });

  it('demande avant de toucher un contenu existant, et respecte un refus', async () => {
    const post = (await t.admin('POST', '/api/posts', { title: 'Existant', slug: 'existant' })).body;
    ai.turns.push({ calls: [{ name: 'update_post', input: { id: post._id, title: 'Changé' } }] });
    const chat = await start(t.admin, adminConfig);
    expect(chat.pending?.name).toBe('update_post');
    expect((await writer('POST', `/api/ai/chats/${chat._id}/confirm`, { callId: chat.pending!.callId, approve: true })).status).toBe(404);
    expect((await writer('GET', `/api/ai/chats/${chat._id}`)).status).toBe(404);
    ai.turns.push({ text: 'Entendu.' });
    await confirm(t.admin, chat, false);
    expect(toolResults()[0]!.content).toContain('refused');
    expect((await t.store.posts.findOne({ _id: post._id }))!.title).toBe('Existant');
  });

  it('échoue si le contenu a changé entre la proposition et la confirmation', async () => {
    const post = (await t.admin('POST', '/api/posts', { title: 'Disputé', slug: 'dispute' })).body;
    ai.turns.push({ calls: [{ name: 'publish_post', input: { id: post._id } }] });
    const chat = await start(t.admin, adminConfig);
    await new Promise((r) => setTimeout(r, 5));
    await t.admin('PUT', `/api/posts/${post._id}`, { ...post, title: 'Revu' });
    ai.turns.push({ text: 'Il a changé.' });
    await confirm(t.admin, chat, true);
    expect(toolResults()[0]!.is_error).toBe(true);
    expect((await t.store.posts.findOne({ _id: post._id }))!.status).toBe('draft');
  });

  it('abandonne l’action en attente si la personne écrit autre chose', async () => {
    ai.turns.push({ calls: [{ name: 'create_category', input: { name: 'Essai IA' } }] });
    const chat = await start(t.admin, adminConfig);
    ai.turns.push({ text: 'D’accord.' });
    const next = await talk(t.admin, `/api/ai/chats/${chat._id}/messages`, { message: 'Non, laisse' });
    expect(next.pending).toBeNull();
    expect(await t.store.categories.findOne({ name: 'Essai IA' })).toBeNull();
  });

  it('crée et modifie une page en gardant les blocs cités', async () => {
    ai.turns.push({ calls: [{ name: 'create_page', input: { title: 'À propos de nous', sections: [section('Un')] } }] }, { text: 'Fait.' });
    const chat = await start(t.admin, adminConfig);
    const page = (await t.store.pages.findOne({ slug: 'a-propos-de-nous' }))!;
    expect(page.published).toBeNull();
    const [s] = page.draft.layout.sections;
    ai.turns.push({ calls: [{ name: 'update_page', input: { id: page._id, sections: [{ id: s!.id, blocks: [{ id: s!.blocks[0]!.id, type: 'paragraph' }, ...section('Deux').blocks] }] } }] }, { text: 'Fait.' });
    const next = await talk(t.admin, `/api/ai/chats/${chat._id}/messages`, { message: 'Ajoute' });
    // Créée dans cette conversation et jamais publiée : sans confirmation.
    expect(next.pending).toBeNull();
    const blocks = (await t.store.pages.findOne({ _id: page._id }))!.draft.layout.sections[0]!.blocks;
    expect(blocks.map((b) => b.props.html)).toEqual(['<p>Un</p>', '<p>Deux</p>']);
    expect(blocks[0]!.id).toBe(s!.blocks[0]!.id);
    expect(blocks[1]!.layout.desktop.row).toBeGreaterThan(blocks[0]!.layout.desktop.row);
  });

  it('suit le niveau de la personne', async () => {
    const offered = async (who: Who) => {
      const id = (await who('POST', '/api/ai/configs', config())).body._id;
      ai.turns.push({ calls: [{ name: 'create_theme', input: { name: 'Interdit' } }] }, { text: 'Impossible.' });
      await start(who, id);
      expect(toolResults()[0]!.is_error).toBe(true);
      return ai.seen.at(-1)!.body.tools!.map((x) => x.name);
    };
    expect(await offered(writer)).not.toContain('create_theme');
    const forReader = await offered(reader);
    expect(forReader.filter((n) => /^(create|update|publish|activate)_/.test(n!))).toEqual([]);
    expect(forReader).not.toContain('report_sales');
    expect(await t.store.themes.findOne({ name: 'Interdit' })).toBeNull();
  });

  it('active un thème seulement après confirmation', async () => {
    ai.turns.push({ calls: [{ name: 'create_theme', input: { name: 'Nuit', tokens: { colors: { background: '#000000' } } } }] });
    ai.turns.push((seen) => ({ calls: [{ name: 'activate_theme', input: { id: JSON.parse((seen.body.messages.at(-1)!.content as { content: string }[])[0]!.content).id } }] }));
    const before = (await t.admin('GET', '/api/settings')).body.activeThemeId;
    const chat = await start(t.admin, adminConfig);
    const theme = (await t.store.themes.findOne({ name: 'Nuit' }))!;
    expect((await t.admin('GET', '/api/settings')).body.activeThemeId).toBe(before);
    ai.turns.push({ text: 'Activé.' });
    await confirm(t.admin, chat, true);
    expect((await t.admin('GET', '/api/settings')).body.activeThemeId).toBe(theme._id);
  });
});

describe('rapports et fournisseurs', () => {
  it('ne transmet aucune donnée personnelle', async () => {
    const form = (await t.admin('POST', '/api/forms', { name: 'Contact', fields: [{ name: 'courriel', label: 'Courriel', type: 'email' }] })).body;
    await t.store.submissions.insertOne({ _id: 'r1', formId: form._id, values: { courriel: 'secret@exemple.com' }, page: '/', createdAt: new Date().toISOString() });
    ai.turns.push({ calls: ['report_forms', 'report_sales', 'report_polls', 'report_activities', 'report_mailings', 'report_traffic', 'report_stock', 'report_site_check', 'report_missing_addresses'].map((name) => ({ name, input: {} })) }, { text: '# Rapport' });
    await start(t.admin, adminConfig, 'Rapport');
    expect(toolResults().filter((r) => r.is_error)).toEqual([]);
    expect(JSON.stringify(toolResults())).toContain('Contact');
    expect(JSON.stringify(ai.seen.at(-1)!.body)).not.toContain('secret@exemple.com');
  });

  it('parle aussi le format Chat Completions, signatures comprises', async () => {
    const id = (await t.admin('POST', '/api/ai/configs', config({ provider: 'gemini', model: 'gemini-x' }))).body._id;
    ai.turns.push({ calls: [{ name: 'list_pages', input: {} }] }, { text: 'Voici.' });
    const chat = await start(t.admin, id);
    expect(chat.entries.map((e) => e.type)).toEqual(['user', 'tool', 'assistant']);
    const sent = ai.seen.at(-1)!;
    expect(sent.url).toBe('https://generativelanguage.googleapis.com/v1beta/openai/chat/completions');
    expect(sent.headers.get('authorization')).toBe(`Bearer ${KEY}`);
    expect(sent.body.messages.map((m) => m.role)).toEqual(['system', 'user', 'assistant', 'tool']);
    expect(JSON.stringify(sent.body.messages[2])).toContain('thought_signature');
  });

  it('rapporte le refus du fournisseur et garde la conversation', async () => {
    ai.turns.push({ status: 401, error: 'invalid x-api-key' });
    const chat = await start(t.admin, adminConfig);
    expect(chat.entries.at(-1)).toMatchObject({ type: 'error', text: expect.stringContaining('invalid x-api-key') });
    ai.turns.push({ text: 'Revenu.' });
    expect((await talk(t.admin, `/api/ai/chats/${chat._id}/messages`, { message: 'Encore' })).entries.at(-1)).toEqual({ type: 'assistant', text: 'Revenu.' });
  });

  it('propose un texte sans outils ni image ajoutée', async () => {
    ai.turns.push({ text: '```html\n<p onclick="x()">Mieux <img src="https://pirate.example/?t=1"></p>\n```' });
    const res = await writer('POST', '/api/ai/complete', { configId: (await writer('GET', '/api/ai/configs')).body[0]._id, action: 'fix', text: '<p>Mieu</p>' });
    expect(res.body).toEqual({ text: '<p>Mieux </p>' });
    expect(ai.seen.at(-1)!.body.tools).toBeUndefined();
    ai.turns.push({ text: '{"colors":{"primary":"#ff0000"}}' });
    const theme = await t.admin('POST', '/api/ai/complete', { configId: adminConfig, action: 'theme', instruction: 'rouge' });
    expect(theme.body.tokens.colors.primary).toBe('#ff0000');
  });
});
