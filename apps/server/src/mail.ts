import type { FastifyInstance } from 'fastify';
import nodemailer from 'nodemailer';
import type { Form } from '@ologic/shared';
import type { Env } from './env';
import { HttpError } from './errors';

export interface Mail { to: string; subject: string; text: string; replyTo?: { name: string; address: string } }
export type SendMail = (mail: Mail) => Promise<void>;

/** `null` tant que SMTP_URL et MAIL_FROM ne sont pas indiqués dans `.env`. */
export function createMailer(env: Env): SendMail | null {
  if (!env.smtpUrl || !env.mailFrom) return null;
  const transport = nodemailer.createTransport({ url: env.smtpUrl, connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 20_000 });
  return async (mail) => void (await transport.sendMail({ from: env.mailFrom, ...mail }));
}

const show = (v: unknown) => (Array.isArray(v) ? v.join(', ') : v === true ? 'Oui' : v === false ? 'Non' : String(v ?? ''));

/** Courriel en texte brut : les valeurs viennent d'un visiteur et ne doivent pas être interprétées. */
export function submissionMail(form: Form, values: Record<string, unknown>, { to, siteName, page, publicUrl }: { to: string; siteName: string; page: string; publicUrl: string }): Mail {
  const sender = form.fields.find((f) => f.type === 'email' && values[f.name]);
  // Le lien n'est ajouté que si PUBLIC_URL est connue : l'en-tête Host d'une requête peut être falsifié.
  const link = publicUrl ? `\nToutes les réponses : ${publicUrl}/admin/formulaires/${form._id}/reponses\n` : '';
  return {
    to,
    subject: `[${siteName}] Nouvelle réponse : ${form.name}`,
    text: `${form.fields.map((f) => `${f.label} : ${show(values[f.name])}`).join('\n')}\n\nEnvoyé depuis la page ${page}\n${link}`,
    ...(sender ? { replyTo: { name: '', address: String(values[sender.name]) } } : {}),
  };
}

export const memberMail = (siteName: string, to: string, subject: string, text: string): Mail => ({ to, subject: `[${siteName}] ${subject}`, text });

export function registerMail(app: FastifyInstance, send: SendMail | null, publicUrl: string) {
  app.get('/api/mail', { config: { access: 'lecture' } }, async () => ({ configured: send !== null, links: publicUrl !== '' }));

  app.post('/api/mail/test', { config: { access: 'admin', rateLimit: { max: 5, timeWindow: '1 minute' } } }, async (req) => {
    if (!send) throw new HttpError(409, "L'envoi de courriels n'est pas configuré : indiquez SMTP_URL et MAIL_FROM dans .env.");
    const to = req.user!.email;
    await send({ to, subject: 'Essai OlogicWeb', text: "L'envoi de courriels fonctionne." }).catch((e: unknown) => {
      req.log.warn(e, 'Envoi du courriel d’essai impossible');
      throw new HttpError(502, `Envoi impossible : ${e instanceof Error ? e.message : 'erreur SMTP'}`);
    });
    return { to };
  });
}
