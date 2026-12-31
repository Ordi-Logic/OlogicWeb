import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { solves } from '../../apps/server/src/captcha';
import { startApp, type TestApp } from './helpers';

let t: TestApp;
let member: Awaited<ReturnType<TestApp['addUser']>>;
let id: string;
beforeAll(async () => {
  t = await startApp();
  member = await t.addUser('membre');
  const created = await t.admin('POST', '/api/activities', { title: 'Sortie', category: 'Plein air', date: '2999-05-01', access: 'public', capacity: 5, maxPersons: 3, fields: [{ id: 'f1', type: 'text', label: 'Allergies', name: 'allergies' }] });
  expect(created.status).toBe(200);
  id = created.body._id;
  const page = (await t.admin('POST', '/api/pages', { title: 'Sortie' })).body;
  const block = { id: 'a', type: 'activity', props: { format: 'form', category: 'Plein air' }, layout: { desktop: { col: 1, span: 12, row: 1, rowSpan: 1 } } };
  const saved = await t.admin('PUT', `/api/pages/${page._id}`, { version: page.version, slug: page.slug, draft: { ...page.draft, layout: { sections: [{ id: 's', blocks: [block] }] } } });
  expect((await t.admin('POST', `/api/pages/${page._id}/publish`, { version: saved.body.version })).status).toBe(200);
});
afterAll(() => t.stop());

describe('bloc Activité avec formulaire', () => {
  it('sert la catégorie, les places et les questions à un visiteur', async () => {
    const { body } = await t.anon('GET', '/sortie');
    expect(body).toContain('Plein air');
    expect(body).toContain('Places disponibles : 5');
    expect(body).toContain('name="q_allergies"');
    expect(body).toContain('name="persons"');
    expect(body).toContain(`data-captcha="/activite/${id}/captcha"`);
  });

  it('inscrit un visiteur depuis le bloc', async () => {
    const task = (await t.anon('GET', `/activite/${id}/captcha`)).body as { id: string };
    let n = 0;
    while (!solves(task.id, String(n))) n++;
    const res = await t.app.inject({ method: 'POST', url: `/activite/${id}`, payload: new URLSearchParams({ name: 'Zoé', email: 'zoe@test.ca', _captcha: `${task.id}:${n}` }).toString(), headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' } });
    expect(res.json()).toEqual({ message: 'Inscription enregistrée.' });
  });

  it('ramène un membre à la page, sans suivre une adresse externe, puis montre son inscription', async () => {
    expect((await member('GET', '/sortie')).body).toContain('name="_page" value="/sortie"');
    for (const from of ['//exemple.org', 'https://exemple.org', '/\\exemple.org']) {
      const res = await member('POST', `/activite/${id}`, { _page: from });
      expect(res.headers.location, from).toBe(`/activite/${id}`);
    }
    const res = await member('POST', `/activite/${id}`, { _page: '/sortie?x=1' });
    expect([res.status, res.headers.location]).toEqual([303, `/sortie#activite-${id}`]);
    const { body } = await member('GET', '/sortie');
    expect(body).toContain('Vous êtes inscrit à cette activité.');
    expect(body).toContain('Gérer mon inscription');
    expect(body).not.toContain('name="_page"');
  });
});
