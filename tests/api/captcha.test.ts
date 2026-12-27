import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CAPTCHA_BITS, solves } from '../../apps/server/src/captcha';
import { startApp, type TestApp } from './helpers';

let t: TestApp;
beforeAll(async () => (t = await startApp()));
afterAll(() => t.stop());

const create = async (captcha?: boolean) =>
  (await t.admin('POST', '/api/forms', { name: 'Essai', captcha, fields: [{ id: 'f1', name: 'message', type: 'text', label: 'Message', required: true }] })).body._id as string;
const submit = (id: string, extra: Record<string, unknown> = {}) =>
  t.app.inject({ method: 'POST', url: `/forms/${id}`, headers: { accept: 'application/json' }, payload: { message: 'Bonjour', ...extra } });
const count = (formId: string) => t.store.submissions.countDocuments({ formId });
const solve = (id: string, valid = true) => {
  let n = 0;
  while (solves(id, String(n)) !== valid) n++;
  return `${id}:${n}`;
};
const challenge = async (formId: string) => (await t.anon('GET', `/forms/${formId}/captcha`)).body as { id: string; bits: number };

describe('captcha', () => {
  it('n’est pas demandé par défaut', async () => {
    const id = await create();
    expect((await t.anon('GET', `/forms/${id}/captcha`)).status).toBe(404);
    expect((await submit(id)).statusCode).toBe(200);
  });

  it('exige un défi résolu, à usage unique et propre au formulaire', async () => {
    const id = await create(true);
    const other = await create(true);
    const task = await challenge(id);
    expect(task.bits).toBe(CAPTCHA_BITS);
    expect((await submit(id)).statusCode).toBe(400);
    expect((await submit(id, { _captcha: solve(task.id, false) })).statusCode).toBe(400);
    expect((await submit(id, { _captcha: solve('invente') })).statusCode).toBe(400);
    expect((await submit(id, { _captcha: solve((await challenge(other)).id) })).statusCode).toBe(400);
    expect(await count(id)).toBe(0);
    const answer = solve(task.id);
    expect((await submit(id, { _captcha: answer })).statusCode).toBe(200);
    expect((await submit(id, { _captcha: answer })).statusCode).toBe(400);
    expect(await count(id)).toBe(1);
  });

  it('refuse un défi expiré', async () => {
    const id = await create(true);
    const task = await challenge(id);
    await t.store.captchas.updateOne({ _id: task.id }, { $set: { expiresAt: Date.now() - 1 } });
    expect((await submit(id, { _captcha: solve(task.id) })).statusCode).toBe(400);
    expect(await count(id)).toBe(0);
  });
});
