import { useEffect, useState } from 'react';
import type { MailSettings, SmtpConfig } from '@ologic/shared';
import { api, useAction, useApi } from '../api';
import { Button, confirmAction, Loader, NumberField, SelectField, showError, TextField, toast } from '../ui';

/** Adresses SMTP des fournisseurs courants; l'identifiant et le mot de passe viennent de leur tableau de bord. */
const PROVIDERS: { value: string; label: string; host: string; user?: string; help?: string }[] = [
  { value: 'mailgun', label: 'Mailgun', host: 'smtp.mailgun.org', help: 'Identifiants SMTP du domaine (pas la clé d’API).' },
  { value: 'mailgun-eu', label: 'Mailgun (Europe)', host: 'smtp.eu.mailgun.org', help: 'Identifiants SMTP du domaine (pas la clé d’API).' },
  { value: 'sendgrid', label: 'SendGrid', host: 'smtp.sendgrid.net', user: 'apikey', help: 'Utilisateur « apikey » ; le mot de passe est la clé d’API.' },
  { value: 'brevo', label: 'Brevo', host: 'smtp-relay.brevo.com', help: 'Identifiant et clé SMTP du compte.' },
  { value: 'postmark', label: 'Postmark', host: 'smtp.postmarkapp.com', help: 'Le jeton du serveur sert d’utilisateur et de mot de passe.' },
  { value: 'gmail', label: 'Gmail / Google Workspace', host: 'smtp.gmail.com', help: 'Utilisez un mot de passe d’application.' },
];
const SECURITY = [{ value: 'starttls', label: 'STARTTLS (port 587)' }, { value: 'tls', label: 'TLS (port 465)' }, { value: 'none', label: 'Aucun chiffrement (réseau local)' }];
const EMPTY: SmtpConfig = { host: '', port: 587, security: 'starttls', user: '', password: '', from: '', fromName: '' };

export function MailCard() {
  const settings = useApi<MailSettings>('mail/config');
  return (
    <section className="card narrow">
      <h2>Envoi de courriels</h2>
      <p>Serveur SMTP ou fournisseur utilisé pour les réponses aux formulaires et l’espace membre.</p>
      <Loader query={settings}>{() => <MailForm settings={settings.data!} />}</Loader>
    </section>
  );
}

function MailForm({ settings: { config, source } }: { settings: MailSettings }) {
  const saved: SmtpConfig = config ? { ...config, password: '' } : EMPTY;
  const [d, setD] = useState(saved);
  const key = JSON.stringify(saved);
  useEffect(() => setD(JSON.parse(key) as SmtpConfig), [key]);
  const save = useAction((c: SmtpConfig) => api.put('/api/mail/config', c), 'mail');
  const remove = useAction(() => api.del('/api/mail/config'), 'mail');
  const test = useAction(() => api.post<{ to: string }>('/api/mail/test'));
  const changed = d.password !== '' || JSON.stringify(d) !== key;
  const provider = PROVIDERS.find((p) => p.host === d.host);
  const set = (patch: Partial<SmtpConfig>) => setD({ ...d, ...patch });
  const choose = (value: string) => {
    const p = PROVIDERS.find((x) => x.value === value);
    set(p ? { host: p.host, port: 587, security: 'starttls', user: p.user ?? d.user } : { host: '' });
  };
  return (
    <>
      {source === 'env' && <p className="hint">L’envoi utilise actuellement SMTP_URL et MAIL_FROM du fichier <code>.env</code>. Un serveur enregistré ici les remplace.</p>}
      {source === null && <p className="hint">Aucun serveur configuré : aucun courriel n’est envoyé.</p>}
      <SelectField label="Fournisseur" value={provider?.value ?? ''} help={provider?.help} options={[{ value: '', label: 'Autre serveur SMTP' }, ...PROVIDERS]} onChange={choose} />
      <TextField label="Serveur SMTP" value={d.host} placeholder="smtp.exemple.com" onChange={(host) => set({ host })} />
      <SelectField label="Chiffrement" value={d.security} options={SECURITY} onChange={(v) => set({ security: v as SmtpConfig['security'], port: v === 'tls' ? 465 : v === 'starttls' ? 587 : 25 })} />
      <NumberField label="Port" min={1} max={65535} value={d.port} onChange={(port) => set({ port })} />
      <TextField label="Utilisateur" help="Vide : sans authentification." value={d.user} autoComplete="off" onChange={(user) => set({ user })} />
      <TextField label="Mot de passe SMTP" type="password" autoComplete="new-password" help={config?.hasPassword ? 'Enregistré. Laissez vide pour le conserver.' : undefined} value={d.password} onChange={(password) => set({ password })} />
      <TextField label="Adresse d’expédition" type="email" help="Autorisée par votre fournisseur." value={d.from} onChange={(from) => set({ from })} />
      <TextField label="Nom de l’expéditeur" value={d.fromName} onChange={(fromName) => set({ fromName })} />
      <div className="row">
        <Button variant="primary" busy={save.isPending} disabled={!changed} onClick={() => save.mutate(d, { onSuccess: () => { set({ password: '' }); toast('Serveur d’envoi enregistré'); }, onError: showError })}>Appliquer</Button>
        <Button busy={test.isPending} disabled={!source || changed} onClick={() => test.mutate(undefined, { onSuccess: (r) => toast(`Courriel d’essai envoyé à ${r.to}`), onError: showError })}>Envoyer un essai à mon adresse</Button>
        {config && <Button variant="ghost" busy={remove.isPending} onClick={async () => { if (await confirmAction({ title: 'Retirer ce serveur d’envoi?', text: 'La configuration et son mot de passe seront effacés. Les réglages de .env, s’il y en a, reprendront.', action: 'Retirer', danger: true })) remove.mutate(undefined, { onError: showError }); }}>Retirer</Button>}
      </div>
    </>
  );
}
