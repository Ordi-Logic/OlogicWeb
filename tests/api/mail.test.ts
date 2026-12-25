import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createMailer, type Mail } from '../../apps/server/src/mail';
import { readEnv } from '../../apps/server/src/env';
import { startApp, type TestApp } from './helpers';

let t: TestApp;
let formId = '';
let broken = false;
const sent: Mail[] = [];
beforeAll(async () => {
  t = await startApp({ PUBLIC_URL: 'https://exemple.test' }, true, undefined, async (mail) => {
    if (broken) throw new Error('SMTP en panne');
    sent.push(mail);
  });
  const form = await t.admin('POST', '/api/forms', {
    name: 'Contact', notifyEmail: 'equipe@exemple.test',
    fields: [{ id: 'a', name: 'courriel', type: 'email', label: 'Courriel', required: true }, { id: 'b', name: 'message', type: 'textarea', label: 'Message' }],
  });
  formId = form.body._id;
});
afterAll(() => t.stop());
beforeEach(() => {
  sent.length = 0;
  broken = false;
});

const submit = (extra: Record<string, unknown> = {}) => t.anon('POST', `/forms/${formId}`, { courriel: 'visiteur@exemple.test', message: 'Bonjour', ...extra });
const count = () => t.store.submissions.countDocuments({ formId });

describe('avis par courriel', () => {
  it('envoie la réponse à l’adresse du formulaire', async () => {
    expect((await submit()).status).toBe(303);
    await expect.poll(() => sent.length).toBe(1);
    expect(sent[0]).toMatchObject({ to: 'equipe@exemple.test', subject: '[Site test] Nouvelle réponse : Contact', replyTo: { address: 'visiteur@exemple.test' } });
    expect(sent[0].text).toContain('Message : Bonjour');
    expect(sent[0].text).toContain(`https://exemple.test/admin/formulaires/${formId}/reponses`);
  });

  it('garde la réponse si l’envoi échoue', async () => {
    broken = true;
    const before = await count();
    expect((await submit()).status).toBe(303);
    expect(await count()).toBe(before + 1);
  });

  it('n’envoie rien pour le champ piège ou sans destinataire', async () => {
    await submit({ _site_web: 'robot' });
    const form = (await t.admin('GET', `/api/forms/${formId}`)).body;
    await t.admin('PUT', `/api/forms/${formId}`, { ...form, notifyEmail: '' });
    await submit();
    expect(sent).toHaveLength(0);
  });

  it('refuse une adresse invalide et propose un essai', async () => {
    expect((await t.admin('POST', '/api/forms', { name: 'X', notifyEmail: 'pas-une-adresse' })).status).toBe(400);
    expect((await t.admin('POST', '/api/mail/test', {})).body).toEqual({ to: 'admin@test.ca' });
  });

  it('reste inactif sans configuration', () => {
    expect(createMailer(readEnv({}))).toBeNull();
  });
});
