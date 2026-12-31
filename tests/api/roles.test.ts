import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { upgradeData } from '../../apps/server/src/upgrade';
import { startApp, type TestApp } from './helpers';

let t: TestApp;
beforeAll(async () => (t = await startApp()));
afterAll(() => t.stop());

describe('passage des niveaux aux rôles', () => {
  it('donne à chaque ancien compte les rôles qui gardent ses accès, une seule fois', async () => {
    const former = { admin: ['admin'], ecriture: ['web', 'boutique', 'activites'], lecture: ['lecture'], porte: ['remise', 'presences'], membre: ['membre'] };
    for (const level of Object.keys(former))
      await t.store.users.insertOne({ _id: `ancien-${level}`, name: level, email: `ancien-${level}@test.ca`, role: level, passwordHash: 'x', createdAt: '', lastLoginAt: null } as never);
    await upgradeData(t.store);
    await upgradeData(t.store);
    for (const [level, roles] of Object.entries(former)) {
      const user = await t.store.users.findOne({ _id: `ancien-${level}` });
      expect(user?.roles, level).toEqual(roles);
      expect(user).not.toHaveProperty('role');
    }
  });
  it('traduit aussi le partage des configurations d’IA', async () => {
    await t.store.aiConfigs.insertOne({ _id: 'ia', share: { userIds: [], roles: ['lecture', 'ecriture'] } } as never);
    await upgradeData(t.store);
    expect((await t.store.aiConfigs.findOne({ _id: 'ia' }))?.share.roles).toEqual(['lecture', 'web', 'boutique', 'activites']);
  });
});
