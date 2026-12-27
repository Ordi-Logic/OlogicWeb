import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { removeUnusedThemes } from '../../apps/server/src/upgrade';
import { startApp, type TestApp } from './helpers';

describe('thèmes fournis', () => {
  let t: TestApp;
  const ids = async () => (await t.store.themes.find().toArray()).map((x) => x._id).sort();
  const add = (id: string) => t.admin('POST', `/api/theme-library/${id}`, {});
  beforeAll(async () => (t = await startApp()));
  afterAll(() => t.stop());

  it("n'installe que le thème actif", async () => {
    expect(await ids()).toEqual(['theme-entreprise']);
    expect((await t.admin('GET', '/api/theme-library')).body).toHaveLength(8);
  });

  it('ajoute un thème à la demande, sans écraser ses modifications', async () => {
    expect((await add('theme-blog')).status).toBe(200);
    await t.admin('PUT', '/api/themes/theme-blog', { ...(await add('theme-blog')).body, name: 'Mon blogue' });
    expect((await add('theme-blog')).body.name).toBe('Mon blogue');
    expect((await add('theme-inconnu')).status).toBe(404);
  });

  it("réserve l'ajout aux administrateurs", async () => {
    const editor = await t.addUser('ecriture');
    expect((await editor('POST', '/api/theme-library/theme-techno', {})).status).toBe(403);
  });

  it('retire une seule fois les thèmes inutilisés et jamais modifiés', async () => {
    for (const id of ['theme-techno', 'theme-circuit']) await add(id);
    await t.admin('PUT', '/api/settings', { activeThemeId: 'theme-circuit' });
    await t.store.collection('upgrades').deleteMany({});
    await removeUnusedThemes(t.store);
    expect(await ids()).toEqual(['theme-blog', 'theme-circuit']);
    await add('theme-techno');
    await removeUnusedThemes(t.store);
    expect(await ids()).toContain('theme-techno');
  });

  it("ne fait rien avant l'installation", async () => {
    const empty = await startApp({}, false);
    expect(await empty.store.themes.countDocuments()).toBe(0);
    await empty.stop();
  });
});
