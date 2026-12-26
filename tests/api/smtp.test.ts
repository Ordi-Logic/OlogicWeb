import { createServer, type AddressInfo, type Server, type Socket } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApp, type TestApp } from './helpers';

/** Serveur SMTP minimal, sans chiffrement : garde les commandes et les messages reçus. */
function fakeSmtp() {
  const lines: string[] = [];
  const server = createServer((socket: Socket) => {
    let data = false;
    let rest = '';
    socket.write('220 test\r\n');
    socket.on('data', (chunk) => {
      const parts = (rest + chunk.toString()).split('\r\n');
      rest = parts.pop()!;
      for (const line of parts) {
        lines.push(line);
        if (data) {
          if (line === '.') { data = false; socket.write('250 ok\r\n'); }
        } else if (/^EHLO/i.test(line)) socket.write('250-test\r\n250 AUTH PLAIN\r\n');
        else if (/^AUTH/i.test(line)) socket.write('235 ok\r\n');
        else if (/^DATA/i.test(line)) { data = true; socket.write('354 go\r\n'); }
        else if (/^QUIT/i.test(line)) socket.end('221 bye\r\n');
        else socket.write('250 ok\r\n');
      }
    });
  });
  return { server, lines };
}

let t: TestApp;
let smtp: { server: Server; lines: string[] };
let config: Record<string, unknown>;
beforeAll(async () => {
  t = await startApp();
  smtp = fakeSmtp();
  await new Promise<void>((done) => smtp.server.listen(0, '127.0.0.1', done));
  config = { host: '127.0.0.1', port: (smtp.server.address() as AddressInfo).port, security: 'none', user: 'site', password: 'secret-smtp', from: 'site@exemple.test', fromName: 'Mon site' };
});
afterAll(async () => {
  await t.stop();
  await new Promise((done) => smtp.server.close(done));
});

const auth = () => smtp.lines.filter((l) => l.startsWith('AUTH')).map((l) => Buffer.from(l.split(' ')[2], 'base64').toString());

describe('configuration SMTP', () => {
  it('s’applique sans redémarrage et envoie par le serveur saisi', async () => {
    expect((await t.admin('GET', '/api/mail')).body.configured).toBe(false);
    expect((await t.admin('PUT', '/api/mail/config', config)).body).toMatchObject({ source: 'interface', config: { hasPassword: true } });
    expect((await t.admin('GET', '/api/mail')).body.configured).toBe(true);
    expect((await t.admin('POST', '/api/mail/test', {})).body).toEqual({ to: 'admin@test.ca' });
    expect(auth().at(-1)).toBe('\0site\0secret-smtp');
    expect(smtp.lines).toContain('From: Mon site <site@exemple.test>');
  });

  it('ne rend jamais le mot de passe', async () => {
    for (const url of ['/api/mail/config', '/api/settings', '/api/export?scope=site&media=0', '/api/db'])
      expect(JSON.stringify((await t.admin('GET', url)).body)).not.toContain('secret-smtp');
    expect((await t.admin('GET', '/api/db/mail')).status).toBe(404);
  });

  it('garde le mot de passe laissé vide, sauf pour un autre serveur ou compte', async () => {
    expect((await t.admin('PUT', '/api/mail/config', { ...config, password: '' })).status).toBe(200);
    await t.admin('POST', '/api/mail/test', {});
    expect(auth().at(-1)).toBe('\0site\0secret-smtp');
    for (const patch of [{ host: 'localhost' }, { user: 'autre' }])
      expect((await t.admin('PUT', '/api/mail/config', { ...config, password: '', ...patch })).status).toBe(400);
  });

  it('est réservée aux administrateurs et validée', async () => {
    const writer = await t.addUser('ecriture');
    expect((await writer('GET', '/api/mail/config')).status).toBe(403);
    expect((await writer('PUT', '/api/mail/config', config)).status).toBe(403);
    expect((await t.admin('PUT', '/api/mail/config', { ...config, from: 'pas-une-adresse' })).status).toBe(400);
  });

  it('se retire', async () => {
    expect((await t.admin('DELETE', '/api/mail/config')).body).toEqual({ source: null, config: null });
    expect((await t.admin('POST', '/api/mail/test', {})).status).toBe(409);
  });
});
