import { useEffect, useRef, useState } from 'react';
import type { MailSettings, SmtpConfig } from '@ologic/shared';
import { api, useAction, useApi } from '../api';
import { Button, confirmAction, Loader, NumberField, SelectField, showError, TextField, toast } from '../ui';
import { tr } from '../i18n';

/** Adresses SMTP des fournisseurs courants; l'identifiant et le mot de passe viennent de leur tableau de bord. */
const PROVIDERS: { value: string; label: string; host: string; user?: string; help?: string }[] = [
  { value: 'mailgun', label: 'Mailgun', host: 'smtp.mailgun.org', help: tr('Identifiants SMTP du domaine (pas la clé d’API).') },
  { value: 'mailgun-eu', label: tr('Mailgun (Europe)'), host: 'smtp.eu.mailgun.org', help: tr('Identifiants SMTP du domaine (pas la clé d’API).') },
  { value: 'sendgrid', label: 'SendGrid', host: 'smtp.sendgrid.net', user: 'apikey', help: tr('Utilisateur « apikey » ; le mot de passe est la clé d’API.') },
  { value: 'brevo', label: 'Brevo', host: 'smtp-relay.brevo.com', help: tr('Identifiant et clé SMTP du compte.') },
  { value: 'postmark', label: 'Postmark', host: 'smtp.postmarkapp.com', help: tr('Le jeton du serveur sert d’utilisateur et de mot de passe.') },
  { value: 'gmail', label: 'Gmail / Google Workspace', host: 'smtp.gmail.com', help: tr('Utilisez un mot de passe d’application.') },
];
const SECURITY = [{ value: 'starttls', label: tr('STARTTLS (port 587)') }, { value: 'tls', label: tr('TLS (port 465)') }, { value: 'none', label: tr('Aucun chiffrement (réseau local)') }];
const EMPTY: SmtpConfig = { host: '', port: 587, security: 'starttls', user: '', password: '', from: '', fromName: '' };

export function PublicUrlCard() {
  const address = useApi<{ url: string; fallback: string }>('mail/public-url');
  return (
    <section className="card narrow">
      <h2>{tr('Adresse publique du site')}</h2>
      <p>{tr('L’adresse que vos visiteurs saisissent pour voir le site. Les liens envoyés par courriel et les paiements en ligne en ont besoin.')}</p>
      <Loader query={address}>{() => <PublicUrlForm {...address.data!} />}</Loader>
    </section>
  );
}

function PublicUrlForm({ url, fallback }: { url: string; fallback: string }) {
  const [d, setD] = useState(url);
  // L'adresse revient normalisée (sans « / » final).
  useEffect(() => setD(url), [url]);
  const save = useAction((next: string) => api.put('/api/mail/public-url', { url: next }), 'mail', 'shop');
  return (
    <>
      {!url && fallback && <p className="hint">{tr('Adresse en vigueur, tirée du fichier')} <code>.env</code> : {fallback}</p>}
      <TextField label={tr('Adresse du site')} type="url" placeholder={fallback || window.location.origin} help={tr('Exemple : https://www.exemple.com')} value={d} onChange={setD} />
      <div className="row">
        <Button variant="primary" busy={save.isPending} disabled={d.trim() === url} onClick={() => save.mutate(d, { onSuccess: () => toast(tr('Adresse enregistrée')), onError: showError })}>{tr('Appliquer')}</Button>
        {!url && !fallback && <Button variant="ghost" onClick={() => setD(window.location.origin)}>{tr('Utiliser l’adresse actuelle')}</Button>}
      </div>
    </>
  );
}

export function MailCard() {
  const settings = useApi<MailSettings>('mail/config');
  return (
    <section className="card narrow">
      <h2>{tr('Envoi de courriels')}</h2>
      <p>{tr('Serveur SMTP ou fournisseur utilisé pour les réponses aux formulaires et l’espace membre.')}</p>
      <Loader query={settings}>{() => <MailForm settings={settings.data!} />}</Loader>
    </section>
  );
}

function MailForm({ settings: { config, source } }: { settings: MailSettings }) {
  const saved: SmtpConfig = config ? { ...config, password: '' } : EMPTY;
  const [d, setD] = useState(saved);
  const key = JSON.stringify(saved);
  // Ce sur quoi repose la saisie : la configuration relue, ou ce qui vient d'être envoyé.
  const synced = useRef(key);
  // Une saisie faite pendant l'enregistrement n'est pas remplacée.
  useEffect(() => {
    const before = synced.current;
    synced.current = key;
    setD((x) => (JSON.stringify({ ...x, password: '' }) === before ? (JSON.parse(key) as SmtpConfig) : x));
  }, [key]);
  const save = useAction((c: SmtpConfig) => api.put('/api/mail/config', c), 'mail');
  const remove = useAction(() => api.del('/api/mail/config'), 'mail');
  const test = useAction(() => api.post<{ to: string }>('/api/mail/test'));
  const changed = d.password !== '' || JSON.stringify(d) !== key;
  const provider = PROVIDERS.find((p) => p.host === d.host);
  const set = (patch: Partial<SmtpConfig>) => setD((x) => ({ ...x, ...patch }));
  const choose = (value: string) => {
    const p = PROVIDERS.find((x) => x.value === value);
    set(p ? { host: p.host, port: 587, security: 'starttls', user: p.user ?? d.user } : { host: '' });
  };
  return (
    <>
      {source === 'env' && <p className="hint">{tr('L’envoi utilise actuellement SMTP_URL et MAIL_FROM du fichier')} <code>.env</code>{tr('. Un serveur enregistré ici les remplace.')}</p>}
      {source === null && <p className="hint">{tr('Aucun serveur configuré : aucun courriel n’est envoyé.')}</p>}
      <SelectField label={tr('Fournisseur')} value={provider?.value ?? ''} help={provider?.help} options={[{ value: '', label: tr('Autre serveur SMTP') }, ...PROVIDERS]} onChange={choose} />
      <TextField label={tr('Serveur SMTP')} value={d.host} placeholder="smtp.exemple.com" onChange={(host) => set({ host })} />
      <SelectField label={tr('Chiffrement')} value={d.security} options={SECURITY} onChange={(v) => set({ security: v as SmtpConfig['security'], port: v === 'tls' ? 465 : v === 'starttls' ? 587 : 25 })} />
      <NumberField label={tr('Port')} min={1} max={65535} value={d.port} onChange={(port) => set({ port })} />
      <TextField label={tr('Utilisateur')} help={tr('Vide : sans authentification.')} value={d.user} autoComplete="off" onChange={(user) => set({ user })} />
      <TextField label={tr('Mot de passe SMTP')} type="password" autoComplete="new-password" help={config?.hasPassword ? tr('Enregistré. Laissez vide pour le conserver.') : undefined} value={d.password} onChange={(password) => set({ password })} />
      <TextField label={tr('Adresse d’expédition')} type="email" help={tr('Autorisée par votre fournisseur.')} value={d.from} onChange={(from) => set({ from })} />
      <TextField label={tr('Nom de l’expéditeur')} value={d.fromName} onChange={(fromName) => set({ fromName })} />
      <div className="row">
        <Button variant="primary" busy={save.isPending} disabled={!changed} onClick={() => { synced.current = JSON.stringify({ ...d, password: '' }); save.mutate(d, { onSuccess: () => { setD((x) => (x.password === d.password ? { ...x, password: '' } : x)); toast(tr('Serveur d’envoi enregistré')); }, onError: (e) => { synced.current = key; showError(e); } }); }}>{tr('Appliquer')}</Button>
        <Button busy={test.isPending} disabled={!source || changed} onClick={() => test.mutate(undefined, { onSuccess: (r) => toast(tr('Courriel d’essai envoyé à {to}', { to: r.to })), onError: showError })}>{tr('Envoyer un essai à mon adresse')}</Button>
        {config && <Button variant="ghost" busy={remove.isPending} onClick={async () => { if (await confirmAction({ title: tr('Retirer ce serveur d’envoi?'), text: tr('La configuration et son mot de passe seront effacés. Les réglages de .env, s’il y en a, reprendront.'), action: tr('Retirer'), danger: true })) remove.mutate(undefined, { onError: showError }); }}>{tr('Retirer')}</Button>}
      </div>
    </>
  );
}
