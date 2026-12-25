import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent, type ReactNode } from 'react';
import { Navigate } from 'react-router';
import { api, ApiError, useApi } from '../api';
import { Button, TextField } from '../ui';

function Gate({ title, intro, children, onSubmit, error, busy, action }: { title: string; intro?: string; children: ReactNode; onSubmit: () => void; error: Error | null; busy: boolean; action: string }) {
  return (
    <main className="gate">
      <form onSubmit={(e: FormEvent) => { e.preventDefault(); onSubmit(); }}>
        <h1>{title}</h1>
        {intro && <p>{intro}</p>}
        {children}
        {error && <p className="error" role="alert">{error.message}</p>}
        <Button type="submit" variant="primary" busy={busy}>{action}</Button>
      </form>
      <div className="gate-grid" aria-hidden="true">{Array.from({ length: 12 }, (_, i) => <i key={i} />)}</div>
    </main>
  );
}

export function Login() {
  const client = useQueryClient();
  const setup = useApi<{ needed: boolean }>('setup');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [needsCode, setNeedsCode] = useState(false);
  const login = useMutation({
    mutationFn: () => api.post('/api/auth/login', { email, password, code }),
    onSuccess: () => client.resetQueries(),
    onError: (e) => { if (e instanceof ApiError && e.details?.totp) setNeedsCode(true); },
  });
  if (setup.data?.needed) return <Navigate to="/setup" replace />;
  return (
    <Gate title="Connexion" onSubmit={() => login.mutate()} error={login.error} busy={login.isPending} action="Se connecter">
      <TextField label="Courriel" type="email" autoComplete="username" required value={email} onChange={setEmail} />
      <TextField label="Mot de passe" type="password" autoComplete="current-password" required value={password} onChange={setPassword} />
      {needsCode && <TextField label="Code de vérification" help="Les 6 chiffres de votre application, ou un code de secours." autoComplete="one-time-code" required value={code} onChange={setCode} />}
    </Gate>
  );
}

export function Setup() {
  const client = useQueryClient();
  const setup = useApi<{ needed: boolean }>('setup');
  const [f, setF] = useState({ token: '', siteName: '', name: '', email: '', password: '' });
  const set = (k: keyof typeof f) => (v: string) => setF({ ...f, [k]: v });
  const run = useMutation({ mutationFn: () => api.post('/api/setup', f), onSuccess: () => client.resetQueries() });
  if (setup.data && !setup.data.needed) return <Navigate to="/" replace />;
  return (
    <Gate title="Installer le site" intro="Le jeton d'installation est affiché dans la console du serveur au démarrage." onSubmit={() => run.mutate()} error={run.error} busy={run.isPending} action="Créer le site">
      <TextField label="Jeton d'installation" required autoComplete="off" value={f.token} onChange={set('token')} />
      <TextField label="Nom du site" required value={f.siteName} onChange={set('siteName')} />
      <TextField label="Votre nom" required autoComplete="name" value={f.name} onChange={set('name')} />
      <TextField label="Courriel" type="email" required autoComplete="username" value={f.email} onChange={set('email')} />
      <TextField label="Mot de passe" help="Au moins 10 caractères." type="password" minLength={10} required autoComplete="new-password" value={f.password} onChange={set('password')} />
    </Gate>
  );
}
