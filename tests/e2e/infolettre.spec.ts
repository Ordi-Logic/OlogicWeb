import { createServer, type AddressInfo, type Socket } from 'node:net';
import { expect, test } from './fixtures';

// Serveur à part : les liens des courriels demandent PUBLIC_URL, et l'abonnement a sa limite de débit.
test.use({ isolate: 'infolettre', serverEnv: { PUBLIC_URL: 'https://exemple.test' } });

/** Serveur SMTP minimal, sans chiffrement : garde le texte reçu. */
function fakeSmtp() {
  let received = '';
  const server = createServer((socket: Socket) => {
    let data = false;
    let rest = '';
    socket.write('220 test\r\n');
    socket.on('data', (chunk) => {
      const parts = (rest + chunk.toString()).split('\r\n');
      rest = parts.pop()!;
      for (const line of parts) {
        if (data) {
          if (line === '.') { data = false; socket.write('250 ok\r\n'); }
          else received += `${line}\n`;
        } else if (/^DATA/i.test(line)) { data = true; socket.write('354 go\r\n'); }
        else if (/^QUIT/i.test(line)) socket.end('221 bye\r\n');
        else socket.write('250 ok\r\n');
      }
    });
  });
  // Le corps est encodé « quoted-printable » : les longues lignes sont coupées.
  return { server, text: () => received.replace(/=\n/g, '').replace(/=3D/g, '=') };
}

test('infolettre : bloc, abonnement, confirmation et envoi possible', async ({ admin, ready, browser, problems }) => {
  const smtp = fakeSmtp();
  await new Promise<void>((done) => smtp.server.listen(0, '127.0.0.1', done));
  try {
    const port = (smtp.server.address() as AddressInfo).port;
    expect((await admin.request.put(`${ready.url}/api/mail/config`, { data: { host: '127.0.0.1', port, security: 'none', from: 'site@exemple.test' } })).ok()).toBe(true);
    const page = await (await admin.request.post(`${ready.url}/api/pages`, { data: { title: 'Nouvelles', slug: 'nouvelles' } })).json();
    page.draft.layout = { sections: [{ id: 's', blocks: [{ id: 'n', type: 'newsletter', props: {}, layout: { desktop: { col: 1, span: 8, row: 1, rowSpan: 1 } } }] }] };
    const saved = await (await admin.request.put(`${ready.url}/api/pages/${page._id}`, { data: { version: page.version, slug: page.slug, draft: page.draft } })).json();
    expect((await admin.request.post(`${ready.url}/api/pages/${page._id}/publish`, { data: { version: saved.version } })).ok()).toBe(true);

    const context = await browser.newContext();
    const visitor = await context.newPage();
    await visitor.goto(`${ready.url}/nouvelles`);
    await visitor.getByLabel('Courriel').fill('bea@exemple.test');
    await visitor.screenshot({ path: 'test-results/infolettre-site.png' });
    await visitor.getByRole('button', { name: 'M’abonner' }).click();
    await expect(visitor.getByText('Consultez vos courriels pour confirmer votre abonnement.')).toBeVisible();

    await expect.poll(smtp.text).toContain('/courriels/confirmation?');
    const path = /https:\/\/exemple\.test(\/courriels\/confirmation\S+)/.exec(smtp.text())![1]!;
    await visitor.goto(ready.url + path);
    await visitor.getByRole('button', { name: 'Confirmer' }).click();
    await expect(visitor.getByText('Vous recevrez désormais l’infolettre.')).toBeVisible();
    await context.close();

    await admin.goto(`${ready.url}/admin/courriels`);
    await expect(admin.getByRole('cell', { name: 'bea@exemple.test', exact: true })).toBeVisible();
    await admin.getByLabel('Destinataires').selectOption('subscribers');
    await expect(admin.getByText('1 destinataires')).toBeVisible();
    await admin.screenshot({ path: 'test-results/infolettre-admin.png', fullPage: true });
    expect(problems).toEqual([]);
  } finally {
    await new Promise((done) => smtp.server.close(done));
  }
});
