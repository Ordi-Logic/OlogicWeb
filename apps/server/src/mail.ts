import type { FastifyInstance } from 'fastify';
import nodemailer from 'nodemailer';
import { createT, zSmtp, type Lang, type T, type Form, type MailSettings, type SmtpConfig, ANY_MODULE } from '@ologic/shared';
import type { Env } from './env';
import { HttpError } from './errors';
import type { Store } from './store';
import { headerLang } from './i18n';

export interface Mail { to: string; subject: string; text: string; replyTo?: { name: string; address: string }; headers?: Record<string, string>; attachments?: { filename: string; content: Buffer; contentType: string }[] }
export type SendMail = (mail: Mail) => Promise<void>;

const TIMEOUTS = { connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 20_000 };

/** `null` tant que SMTP_URL et MAIL_FROM ne sont pas indiqués dans `.env`. */
export function createMailer(env: Env): SendMail | null {
  if (!env.smtpUrl || !env.mailFrom) return null;
  const transport = nodemailer.createTransport({ url: env.smtpUrl, ...TIMEOUTS });
  return async (mail) => void (await transport.sendMail({ from: env.mailFrom, ...mail }));
}

function smtpMailer({ host, port, security, user, password, from, fromName }: SmtpConfig): SendMail {
  const transport = nodemailer.createTransport({ host, port, secure: security === 'tls', requireTLS: security === 'starttls', ignoreTLS: security === 'none', auth: user ? { user, pass: password } : undefined, ...TIMEOUTS });
  return async (mail) => void (await transport.sendMail({ from: fromName ? { name: fromName, address: from } : from, ...mail }));
}

/** Envoi en vigueur : la configuration de l'administration, sinon celle de `.env`. `send` change sans redémarrage. */
export interface Mailer {
  readonly send: SendMail | null;
  settings(): MailSettings;
  save(input: unknown): Promise<void>;
  remove(): Promise<void>;
}

export async function createMailService(store: Store, fallback: SendMail | null): Promise<Mailer> {
  const col = store.collection<SmtpConfig & { _id: string }>('mail');
  let config: SmtpConfig | null = null;
  let send = fallback;
  const apply = (next: SmtpConfig | null) => {
    config = next;
    send = next ? smtpMailer(next) : fallback;
  };
  const stored = await col.findOne({ _id: 'smtp' });
  // Un document abîmé ne doit pas empêcher le site de démarrer : `.env` reprend alors la main.
  apply(zSmtp.safeParse(stored).data ?? null);

  return {
    get send() {
      return send;
    },
    settings() {
      if (!config) return { source: fallback ? 'env' : null, config: null };
      const { password, ...rest } = config;
      return { source: 'interface', config: { ...rest, hasPassword: password !== '' } };
    },
    async save(input) {
      const next = zSmtp.parse(input);
      if (!next.user) next.password = '';
      else if (!next.password) {
        // Le mot de passe enregistré n'est pas envoyé à un autre serveur ni à un autre compte.
        if (!config?.password || config.host.toLowerCase() !== next.host.toLowerCase() || config.user !== next.user) throw new HttpError(400, 'Indiquez le mot de passe');
        next.password = config.password;
      }
      await col.replaceOne({ _id: 'smtp' }, { _id: 'smtp', ...next }, { upsert: true });
      apply(next);
    },
    async remove() {
      await col.deleteOne({ _id: 'smtp' });
      apply(null);
    },
  };
}

const show = (t: T, v: unknown) => (Array.isArray(v) ? v.join(', ') : v === true ? t('Oui') : v === false ? t('Non') : String(v ?? ''));

/** Courriel en texte brut : les valeurs viennent d'un visiteur et ne doivent pas être interprétées. */
export function submissionMail(form: Form, values: Record<string, unknown>, { to, siteName, page, publicUrl, lang }: { to: string; siteName: string; page: string; publicUrl: string; lang: Lang }): Mail {
  const t = createT(lang);
  const sender = form.fields.find((f) => f.type === 'email' && values[f.name]);
  // Le lien n'est ajouté que si PUBLIC_URL est connue : l'en-tête Host d'une requête peut être falsifié.
  const link = publicUrl ? `\n${t('Toutes les réponses : {url}', { url: `${publicUrl}/admin/formulaires/${form._id}/reponses` })}\n` : '';
  return {
    to,
    subject: `[${siteName}] ${t('Nouvelle réponse : {name}', { name: form.name })}`,
    text: `${form.fields.map((f) => t('{label} : {value}', { label: f.label, value: show(t, values[f.name]) })).join('\n')}\n\n${t('Envoyé depuis la page {page}', { page })}\n${link}`,
    ...(sender ? { replyTo: { name: '', address: String(values[sender.name]) } } : {}),
  };
}

export const memberMail = (siteName: string, to: string, subject: string, text: string): Mail => ({ to, subject: `[${siteName}] ${subject}`, text });

export function registerMail(app: FastifyInstance, mailer: Mailer, env: Pick<Env, 'publicUrl'>) {
  const admin = { config: { access: 'admin' as const } };
  app.get('/api/mail', { config: { access: ANY_MODULE } }, async () => ({ configured: mailer.send !== null, links: env.publicUrl !== '' }));

  app.get('/api/mail/config', admin, async () => mailer.settings());
  app.put('/api/mail/config', admin, async (req) => {
    await mailer.save(req.body);
    return mailer.settings();
  });
  app.delete('/api/mail/config', admin, async () => {
    await mailer.remove();
    return mailer.settings();
  });

  app.post('/api/mail/test', { config: { access: 'admin', rateLimit: { max: 5, timeWindow: '1 minute' } } }, async (req) => {
    const { send } = mailer;
    if (!send) throw new HttpError(409, "L'envoi de courriels n'est pas configuré : indiquez un serveur SMTP dans « Réglages ».");
    const to = req.user!.email;
    const t = createT(headerLang(req));
    await send({ to, subject: t('Essai OlogicWeb'), text: t("L'envoi de courriels fonctionne.") }).catch((e: unknown) => {
      req.log.warn(e, 'Envoi du courriel d’essai impossible');
      throw new HttpError(502, 'Envoi impossible : {reason}', undefined, (t) => ({ reason: e instanceof Error ? e.message : t('erreur SMTP') }));
    });
    return { to };
  });
}
