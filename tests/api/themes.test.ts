import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addNewThemes } from '../../apps/server/src/seed';
import { startApp, type TestApp } from './helpers';

describe('thèmes fournis ajoutés au démarrage', () => {
  let t: TestApp;
  const has = async (_id: string) => !!(await t.store.themes.findOne({ _id }));
  beforeAll(async () => (t = await startApp()));
  afterAll(() => t.stop());

  it('ajoute un nouveau thème à un site déjà installé, sans ramener les anciens', async () => {
    await t.store.themes.deleteOne({ _id: 'theme-cadet-air' });
    await t.store.themes.deleteOne({ _id: 'theme-blog' });
    await t.store.collection('offeredThemes').deleteMany({});
    await addNewThemes(t.store);
    expect(await has('theme-cadet-air')).toBe(true);
    expect(await has('theme-blog')).toBe(false);
  });

  it('ne ramène pas un thème supprimé après son ajout', async () => {
    await t.store.themes.deleteOne({ _id: 'theme-cadet-air' });
    await addNewThemes(t.store);
    expect(await has('theme-cadet-air')).toBe(false);
  });

  it("n'ajoute rien avant l'installation", async () => {
    const empty = await startApp({}, false);
    expect(await empty.store.themes.countDocuments()).toBe(0);
    await empty.stop();
  });
});
