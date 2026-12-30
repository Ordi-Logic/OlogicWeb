import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent, type ReactNode } from 'react';
import { Navigate } from 'react-router';
import { Brand } from '../components/Brand';
import { LangSelect } from '../components/LangSelect';
import { ThemeSelect } from '../components/ThemeSelect';
import { api, ApiError, useApi } from '../api';
import { Button, Modal, TextField, Toggle } from '../ui';
import type { PublicUser } from '@ologic/shared';
import { tr } from '../i18n';

function Gate({ title, intro, children, onSubmit, error, busy, action }: { title: string; intro?: string; children: ReactNode; onSubmit: () => void; error: Error | null; busy: boolean; action: string }) {
  return (
    <main className="auth">
      <Brand />
      <form onSubmit={(e: FormEvent) => { e.preventDefault(); onSubmit(); }}>
        <h1>{title}</h1>
        {intro && <p>{intro}</p>}
        {children}
        {error && <p className="error" role="alert">{error.message}</p>}
        <Button type="submit" variant="primary" busy={busy}>{action}</Button>
        <div className="preferences"><LangSelect /><ThemeSelect /></div>
      </form>
    </main>
  );
}

function useLogin(done: () => unknown) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [needsCode, setNeedsCode] = useState(false);
  const login = useMutation({
    mutationFn: () => api.post<{ user?: PublicUser }>('/api/auth/login', { email, password, code }),
    onSuccess: done,
    onError: (e) => { if (e instanceof ApiError && e.details?.totp) setNeedsCode(true); },
  });
  const fields = (
    <>
      <TextField label={tr('Courriel')} type="email" autoComplete="username" required value={email} onChange={setEmail} />
      <TextField label={tr('Mot de passe')} type="password" autoComplete="current-password" required value={password} onChange={setPassword} />
      {needsCode && <TextField label={tr('Code de vérification')} help={tr('Les 6 chiffres de votre application, ou un code de secours.')} autoComplete="one-time-code" required value={code} onChange={setCode} />}
    </>
  );
  return { login, fields };
}

export function Login() {
  const client = useQueryClient();
  const setup = useApi<{ needed: boolean }>('setup');
  const { login, fields } = useLogin(() => client.resetQueries());
  if (setup.data?.needed) return <Navigate to="/setup" replace />;
  return (
    <Gate title={tr('Connexion')} onSubmit={() => login.mutate()} error={login.error} busy={login.isPending} action={tr('Se connecter')}>
      {fields}
    </Gate>
  );
}

/** Session expirée : la connexion s'ouvre par-dessus l'écran en cours, qui garde sa saisie. */
export function Relogin({ user }: { user: PublicUser }) {
  const client = useQueryClient();
  const { login, fields } = useLogin(async () => {
    const { user: now } = await api.get<{ user: PublicUser | null }>('/api/auth/me');
    // Une autre personne ne doit pas hériter de la saisie de la précédente.
    if (now?._id !== user._id) return client.resetQueries();
    await client.invalidateQueries();
  });
  return (
    <Modal title={tr('Session expirée')} onClose={() => undefined}>
      <form onSubmit={(e: FormEvent) => { e.preventDefault(); login.mutate(); }}>
        <p>{tr('Reconnectez-vous pour continuer. Ce que vous avez saisi est toujours là.')}</p>
        {fields}
        {login.error && <p className="error" role="alert">{login.error.message}</p>}
        <Button type="submit" variant="primary" busy={login.isPending}>{tr('Se connecter')}</Button>
      </form>
    </Modal>
  );
}

export function Setup() {
  const client = useQueryClient();
  const setup = useApi<{ needed: boolean }>('setup');
  const [f, setF] = useState({ token: '', siteName: '', name: '', email: '', password: '' });
  const set = (k: keyof typeof f) => (v: string) => setF({ ...f, [k]: v });
  const [telemetry, setTelemetry] = useState(true);
  const run = useMutation({ mutationFn: () => api.post('/api/setup', { ...f, telemetry }), onSuccess: () => client.resetQueries() });
  if (setup.data && !setup.data.needed) return <Navigate to="/" replace />;
  return (
    <Gate title={tr('Installer le site')} intro={tr('Le jeton d\'installation est affiché dans la console du serveur au démarrage.')} onSubmit={() => run.mutate()} error={run.error} busy={run.isPending} action={tr('Créer le site')}>
      <TextField label={tr('Jeton d\'installation')} required autoComplete="off" value={f.token} onChange={set('token')} />
      <TextField label={tr('Nom du site')} required value={f.siteName} onChange={set('siteName')} />
      <TextField label={tr('Votre nom')} required autoComplete="name" value={f.name} onChange={set('name')} />
      <TextField label={tr('Courriel')} type="email" required autoComplete="username" value={f.email} onChange={set('email')} />
      <TextField label={tr('Mot de passe')} help={tr('Au moins 10 caractères.')} type="password" minLength={10} required autoComplete="new-password" value={f.password} onChange={set('password')} />
      <Toggle label={tr('Envoyer les données d’installation à Ordi-Logic')} checked={telemetry} onChange={setTelemetry} />
      <p className="hint">{tr('Chaque jour : un identifiant aléatoire, la version, le type d’installation, le matériel et la clé de licence. Ni nom, ni courriel, ni contenu. Modifiable dans « Licence ».')}</p>
    </Gate>
  );
}
