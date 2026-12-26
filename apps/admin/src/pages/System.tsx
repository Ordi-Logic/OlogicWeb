import { useQueryClient } from '@tanstack/react-query';
import { Download, FileUp, Pencil, Plus, ShieldOff, Trash2 } from 'lucide-react';
import { toDataURL } from 'qrcode';
import { useEffect, useState } from 'react';
import { BUILTIN_VARS, ROLE_LABELS, ROLES, type FullBackupStatus, type ImportPreview, type PublicUser, type Role, type Settings, type UpdateStatus } from '@ologic/shared';
import { api, useAction, useApi, useCan, useMe, type PageSummary } from '../api';
import { MailCard } from '../components/MailCard';
import { ImageInput } from '../components/MediaPicker';
import { Button, confirmAction, download, Empty, fmtDate, fmtSize, Loader, Modal, PageHead, SelectField, showError, TextArea, TextField, toast, Toggle } from '../ui';

/* ---------- Utilisateurs ---------- */
const ROLE_HELP: Record<Role, string> = {
  membre: "Voit le contenu réservé du site. Aucun accès à l'administration.",
  lecture: "Consulte l'administration sans rien modifier.",
  ecriture: 'Crée, modifie et publie le contenu. Voit les réponses aux formulaires.',
  admin: 'Gère aussi les utilisateurs, les thèmes, les réglages, les données et les imports.',
};
function UserForm({ user, onClose }: { user: PublicUser | null; onClose: () => void }) {
  const [d, setD] = useState({ name: user?.name ?? '', email: user?.email ?? '', role: user?.role ?? ('ecriture' as Role), password: '' });
  const save = useAction((b: typeof d) => (user ? api.put(`/api/users/${user._id}`, b) : api.post('/api/users', b)), 'users', 'me');
  return (
    <Modal title={user ? `Modifier ${user.name}` : 'Nouvel utilisateur'} onClose={onClose} footer={<><Button onClick={onClose}>Annuler</Button><Button variant="primary" busy={save.isPending} onClick={() => save.mutate(d, { onSuccess: () => { toast('Utilisateur enregistré'); onClose(); }, onError: showError })}>Enregistrer</Button></>}>
      <TextField label="Nom" value={d.name} onChange={(name) => setD({ ...d, name })} />
      <TextField label="Courriel" type="email" value={d.email} onChange={(email) => setD({ ...d, email })} />
      <SelectField label="Niveau d'accès" value={d.role} help={ROLE_HELP[d.role]} options={ROLES.map((r) => ({ value: r, label: ROLE_LABELS[r] }))} onChange={(role) => setD({ ...d, role: role as Role })} />
      <TextField label={user ? 'Nouveau mot de passe' : 'Mot de passe'} type="password" autoComplete="new-password" help={user ? "Laissez vide pour ne pas le changer. Le changer déconnecte l'utilisateur." : 'Au moins 10 caractères.'} value={d.password} onChange={(password) => setD({ ...d, password })} />
    </Modal>
  );
}
export function Users() {
  const users = useApi<PublicUser[]>('users');
  const me = useMe();
  const [form, setForm] = useState<PublicUser | 'new' | null>(null);
  const remove = useAction((id: string) => api.del(`/api/users/${id}`), 'users');
  const reset2fa = useAction((id: string) => api.del(`/api/users/${id}/totp`), 'users');
  const approve = useAction((id: string) => api.post(`/api/users/${id}/approve`), 'users');
  // Les demandes à traiter en premier.
  const list = [...(users.data ?? [])].sort((a, b) => Number(b.status === 'pending') - Number(a.status === 'pending'));
  const waiting = list.filter((u) => u.status === 'pending').length;
  return (
    <>
      <PageHead title="Utilisateurs"><Button variant="primary" icon={<Plus size={16} />} onClick={() => setForm('new')}>Nouvel utilisateur</Button></PageHead>
      <Loader query={users}>
        {() => (
          <>
          {waiting > 0 && <p role="status">{waiting === 1 ? '1 compte attend votre approbation.' : `${waiting} comptes attendent votre approbation.`}</p>}
          <table>
            <thead><tr><th>Nom</th><th>Courriel</th><th>Niveau</th><th>Dernière connexion</th><th><span className="sr">Actions</span></th></tr></thead>
            <tbody>{list.map((u) => <tr key={u._id}><td>{u.name}{u._id === me.data?._id && <span className="tag">Vous</span>}{u.totp && <span className="tag tag-ok">2FA</span>}{u.status === 'pending' && <span className="tag">À approuver</span>}{u.status === 'unconfirmed' && <span className="tag">Courriel non confirmé</span>}</td><td>{u.email}</td><td>{ROLE_LABELS[u.role]}</td><td>{fmtDate(u.lastLoginAt)}</td><td className="row-actions">{u.status === 'pending' && <Button variant="primary" aria-label={`Approuver ${u.name}`} onClick={() => approve.mutate(u._id, { onSuccess: () => toast('Compte approuvé'), onError: showError })}>Approuver</Button>}<Button variant="ghost" icon={<Pencil size={15} />} aria-label={`Modifier ${u.name}`} onClick={() => setForm(u)} />{u.totp && u._id !== me.data?._id && <Button variant="ghost" icon={<ShieldOff size={15} />} title="Retirer la double authentification" aria-label={`Retirer la double authentification de ${u.name}`} onClick={async () => { if (await confirmAction({ title: `Retirer la double authentification de ${u.name}?`, text: 'Le mot de passe suffira pour se connecter. À faire seulement si le téléphone et les codes de secours sont perdus.', action: 'Retirer', danger: true })) reset2fa.mutate(u._id, { onError: showError }); }} />}{u._id !== me.data?._id && <Button variant="ghost" icon={<Trash2 size={15} />} aria-label={`Supprimer ${u.name}`} onClick={async () => { if (await confirmAction({ title: `Supprimer ${u.name}?`, text: 'Ce compte ne pourra plus se connecter. Le contenu créé est conservé.', action: 'Supprimer', danger: true })) remove.mutate(u._id, { onError: showError }); }} />}</td></tr>)}</tbody>
          </table>
          </>
        )}
      </Loader>
      {form && <UserForm user={form === 'new' ? null : form} onClose={() => setForm(null)} />}
    </>
  );
}

/* ---------- Mon compte ---------- */
function TwoFactor({ active }: { active: boolean }) {
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [pending, setPending] = useState<{ secret: string; qr: string } | null>(null);
  const [recovery, setRecovery] = useState<string[] | null>(null);
  const setup = useAction(async () => {
    const { secret, uri } = await api.post<{ secret: string; uri: string }>('/api/auth/totp/setup', { password });
    return { secret, qr: await toDataURL(uri, { margin: 2, width: 200 }) };
  });
  const enable = useAction(() => api.post<{ recoveryCodes: string[] }>('/api/auth/totp/enable', { password, secret: pending!.secret, code }), 'me', 'users');
  const disable = useAction(() => api.post('/api/auth/totp/disable', { password }), 'me', 'users');
  const reset = () => { setPassword(''); setCode(''); setPending(null); };
  const submit = () => {
    if (active) disable.mutate(undefined, { onSuccess: () => { toast('Double authentification désactivée'); reset(); setRecovery(null); }, onError: showError });
    else if (pending) enable.mutate(undefined, { onSuccess: (r) => { setRecovery(r.recoveryCodes); reset(); }, onError: showError });
    else setup.mutate(undefined, { onSuccess: setPending, onError: showError });
  };
  return (
    <form className="card narrow" onSubmit={(e) => { e.preventDefault(); submit(); }}>
      <h2>Double authentification</h2>
      <p>{active ? 'Active. La connexion demande un code de votre application en plus du mot de passe.' : 'Ajoute à la connexion un code à 6 chiffres donné par une application d’authentification.'}</p>
      {recovery && (
        <div role="status">
          <p><strong>Notez ces codes de secours maintenant : ils ne seront plus affichés.</strong> Chacun remplace une fois le code de l’application.</p>
          <ul className="recovery-codes">{recovery.map((c) => <li key={c}><code>{c}</code></li>)}</ul>
        </div>
      )}
      {pending && (
        <>
          <p>Lisez ce code avec votre application, ou saisissez la clé <code className="secret">{pending.secret}</code>, puis entrez le code affiché.</p>
          <img src={pending.qr} width={200} height={200} alt="Code QR de la double authentification" />
          <TextField label="Code de vérification" inputMode="numeric" autoComplete="one-time-code" required value={code} onChange={setCode} />
        </>
      )}
      {!pending && <TextField label="Votre mot de passe" type="password" autoComplete="current-password" required value={password} onChange={setPassword} />}
      <div className="row">
        <Button type="submit" variant={active ? 'danger' : 'primary'} busy={setup.isPending || enable.isPending || disable.isPending}>{active ? 'Désactiver' : pending ? 'Confirmer' : 'Activer'}</Button>
        {pending && <Button onClick={reset}>Annuler</Button>}
      </div>
    </form>
  );
}

export function Account() {
  const me = useMe();
  const [d, setD] = useState({ current: '', password: '', again: '' });
  const save = useAction(() => api.post('/api/auth/password', { current: d.current, password: d.password }));
  const mismatch = d.again !== '' && d.again !== d.password;
  return (
    <>
      <PageHead title="Mon compte" intro={me.data && `${me.data.name}, ${me.data.email}. Niveau : ${ROLE_LABELS[me.data.role]}.`} />
      <form className="card narrow" onSubmit={(e) => { e.preventDefault(); save.mutate(undefined, { onSuccess: () => { toast('Mot de passe changé. Vos autres sessions sont fermées.'); setD({ current: '', password: '', again: '' }); }, onError: showError }); }}>
        <h2>Changer le mot de passe</h2>
        <TextField label="Mot de passe actuel" type="password" autoComplete="current-password" required value={d.current} onChange={(current) => setD({ ...d, current })} />
        <TextField label="Nouveau mot de passe" type="password" autoComplete="new-password" minLength={10} required help="Au moins 10 caractères." value={d.password} onChange={(password) => setD({ ...d, password })} />
        <TextField label="Répéter le nouveau mot de passe" type="password" autoComplete="new-password" required help={mismatch ? 'Les deux mots de passe diffèrent.' : undefined} value={d.again} onChange={(again) => setD({ ...d, again })} />
        <Button type="submit" variant="primary" busy={save.isPending} disabled={!d.password || d.password !== d.again}>Changer le mot de passe</Button>
      </form>
      {me.data && <TwoFactor active={me.data.totp} />}
    </>
  );
}

/* ---------- Réglages ---------- */
/** Rien n'est demandé à GitHub tant que l'administrateur n'a pas cliqué. */
function Updates() {
  const check = useAction(() => api.get<UpdateStatus>('/api/update'));
  const latest = check.data?.latest;
  return (
    <section className="card narrow">
      <h2>Mises à jour</h2>
      <p>Compare la version installée à la dernière Release publiée sur GitHub. Rien n'est installé.</p>
      <Button busy={check.isPending} onClick={() => check.mutate(undefined)}>Vérifier les mises à jour</Button>
      <div role="status">
        {check.isError && <p>{check.error.message}</p>}
        {check.data && !latest && <p>Version installée : {check.data.current}. Aucune Release n'est publiée pour le moment.</p>}
        {check.data && latest && (
          <>
            <p>
              {latest.newer === true && <strong>La version {latest.version} est disponible. </strong>}
              {latest.newer === false && <strong>OlogicWeb est à jour. </strong>}
              {latest.newer === null && <strong>Dernière Release : {latest.version}. </strong>}
              Version installée : {check.data.current}.
            </p>
            {latest.newer !== false && (
              <>
                <h3>{latest.name}{latest.publishedAt && <small> {fmtDate(latest.publishedAt)}</small>}</h3>
                {latest.notes && <p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{latest.notes}</p>}
                <p><a href={latest.url} target="_blank" rel="noopener noreferrer">Voir la Release sur GitHub</a></p>
              </>
            )}
          </>
        )}
      </div>
    </section>
  );
}

function Members({ settings, disabled, onChange }: { settings: Settings; disabled: boolean; onChange: (registration: boolean) => void }) {
  const mail = useApi<{ configured: boolean; links: boolean }>('mail');
  return (
    <fieldset className="plain card narrow" disabled={disabled}>
      <h2>Espace membre</h2>
      <p>Les membres se connectent sur <a href="/espace-membre/connexion" target="_blank" rel="noreferrer">/espace-membre/connexion</a> et voient le contenu réservé.</p>
      <Toggle label="Inscription libre" checked={settings.registration} onChange={onChange} />
      <p className="hint">Un administrateur approuve chaque compte dans « Utilisateurs ». Avec l'envoi de courriels, le visiteur confirme d'abord son adresse.</p>
      {mail.data && !(mail.data.configured && mail.data.links) && <p role="alert">Sans serveur d’envoi (ci-dessous) ou sans PUBLIC_URL dans <code>.env</code>, les adresses des inscrits ne sont pas vérifiées et « Mot de passe oublié » reste fermé.</p>}
    </fieldset>
  );
}

function Variables({ settings, disabled, onChange }: { settings: Settings; disabled: boolean; onChange: (patch: Partial<Settings>) => void }) {
  const list = settings.variables;
  const set = (i: number, patch: Partial<Settings['variables'][number]>) => onChange({ variables: list.map((v, n) => (n === i ? { ...v, ...patch } : v)) });
  return (
    <fieldset className="plain card narrow" disabled={disabled}>
      <h2>Variables</h2>
      <p>Écrivez <code>{'{{nom}}'}</code> dans le texte d'un bloc pour y placer une valeur. Fournies : {Object.keys(BUILTIN_VARS).map((n) => `{{${n}}}`).join(', ')}.</p>
      <SelectField label="Fuseau horaire" help="Pour la date et l'heure." value={settings.timeZone} options={[{ value: '', label: 'Celui du serveur' }, ...Intl.supportedValuesOf('timeZone').map((z) => ({ value: z, label: z }))]} onChange={(timeZone) => onChange({ timeZone })} />
      {list.map((v, i) => (
        <fieldset key={i} className="item">
          <legend>{v.name ? `{{${v.name}}}` : 'Nouvelle variable'}</legend>
          <TextField label="Nom" help="Minuscules, chiffres et _. Exemple : telephone" value={v.name} onChange={(name) => set(i, { name })} />
          <TextField label="Valeur" value={v.value} onChange={(value) => set(i, { value })} />
          <Button icon={<Trash2 size={14} />} onClick={() => onChange({ variables: list.filter((_, n) => n !== i) })}>Retirer</Button>
        </fieldset>
      ))}
      <Button icon={<Plus size={14} />} onClick={() => onChange({ variables: [...list, { name: '', value: '' }] })}>Ajouter une variable</Button>
    </fieldset>
  );
}

export function SettingsPage() {
  const settings = useApi<Settings>('settings');
  const pages = useApi<PageSummary[]>('pages');
  const admin = useCan('admin');
  const [d, setD] = useState<Settings | null>(null);
  useEffect(() => { if (settings.data) setD(settings.data); }, [settings.data]);
  const save = useAction((s: Settings) => api.put('/api/settings', s), 'settings', 'editor');
  if (!d) return <Loader query={settings}>{() => null}</Loader>;
  const home = pages.data?.find((p) => p._id === d.homePageId);
  return (
    <>
      <PageHead title="Réglages">{admin && <Button variant="primary" busy={save.isPending} onClick={() => save.mutate(d, { onSuccess: () => toast('Réglages enregistrés'), onError: showError })}>Enregistrer</Button>}</PageHead>
      <fieldset className="plain card narrow" disabled={!admin}>
        <TextField label="Nom du site" value={d.siteName} onChange={(siteName) => setD({ ...d, siteName })} />
        <TextArea label="Description" help="Utilisée par les moteurs de recherche pour la page d'accueil." value={d.description} onChange={(description) => setD({ ...d, description })} />
        <SelectField label="Page d'accueil" value={d.homePageId} help={home && !home.published ? "Cette page n'est pas publiée : l'accueil du site affichera « Page introuvable »." : undefined} options={(pages.data ?? []).filter((p) => p.kind === 'page').map((p) => ({ value: p._id, label: p.title }))} onChange={(homePageId) => setD({ ...d, homePageId })} />
        <TextField label="Langue du site" help="Exemples : fr, fr-CA, en." value={d.language} onChange={(language) => setD({ ...d, language })} />
        <ImageInput label="Icône du site" value={d.favicon} onChange={(favicon) => setD({ ...d, favicon })} />
      </fieldset>
      <Members settings={d} disabled={!admin} onChange={(registration) => setD({ ...d, registration })} />
      <Variables settings={d} disabled={!admin} onChange={(patch) => setD({ ...d, ...patch })} />
      {admin && <MailCard />}
      {admin && <Updates />}
    </>
  );
}

/* ---------- Import et export ---------- */
const NAMES: Record<string, string> = { site: 'Site complet', themes: 'Thèmes', categories: 'Catégories', menus: 'Menus', forms: 'Formulaires', contentTypes: 'Collections', entries: 'Entrées', dataSources: "Sources d'API", blockTemplates: 'Blocs modèles', templates: 'Modèles de page', posts: 'Articles', pages: 'Pages' };
interface Backup { _id: string; createdAt: string; size: number; reason: string }

function FullBackup() {
  const status = useApi<FullBackupStatus>('full-backup');
  return (
    <section className="card">
      <h2>Copie complète du serveur</h2>
      <p>Tout le site, images, comptes et réponses aux formulaires compris, dans un dossier du serveur.</p>
      <Loader query={status}>
        {() => {
          const s = status.data!;
          if (!s.enabled) return <Empty>Désactivée. Indiquez BACKUP_DIR dans .env pour l’activer.</Empty>;
          return (
            <>
              <p>{s.lastAt ? `Dernière copie : ${fmtDate(s.lastAt)}. ${s.count} conservée(s).` : 'Aucune copie pour le moment.'} {s.everyHours ? `Une copie est faite toutes les ${s.everyHours} h.` : 'Copie manuelle seulement (npm run backup).'}</p>
              {s.error && <p className="error" role="alert">La dernière tentative a échoué : {s.error}</p>}
            </>
          );
        }}
      </Loader>
    </section>
  );
}

export function Transfer() {
  const client = useQueryClient();
  const backups = useApi<Backup[]>('backups');
  const [media, setMedia] = useState(true);
  const [file, setFile] = useState<{ name: string; data: unknown; preview: ImportPreview } | null>(null);
  const [mode, setMode] = useState<'overwrite' | 'skip' | 'replace'>('overwrite');
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<unknown>, message?: string) => {
    setBusy(true);
    try {
      await fn();
      if (message) { toast(message); await client.invalidateQueries(); }
    } catch (e) {
      showError(e);
    } finally {
      setBusy(false);
    }
  };
  const read = (f: File) => run(async () => {
    let data: unknown;
    try {
      data = JSON.parse(await f.text());
    } catch {
      throw new Error("Ce fichier n'est pas du JSON valide.");
    }
    const preview = await api.post<ImportPreview>('/api/import/preview', data);
    setMode('overwrite');
    setFile({ name: f.name, data, preview });
  });
  const conflicts = file?.preview.collections.reduce((n, c) => n + c.conflicts.length, 0) ?? 0;
  const apply = async () => {
    if (mode === 'replace' && !(await confirmAction({ title: 'Remplacer tout le contenu du site?', text: 'Le contenu actuel sera effacé, puis remplacé par celui du fichier. Une sauvegarde est créée avant.', action: 'Remplacer', danger: true }))) return;
    await run(async () => {
      await api.post('/api/import', { file: file!.data, mode: mode === 'replace' ? 'replace' : 'merge', onConflict: mode === 'skip' ? 'skip' : 'overwrite' });
      setFile(null);
    }, 'Import terminé');
  };
  return (
    <>
      <PageHead title="Import et export" />
      <section className="card">
        <h2>Exporter le site</h2>
        <p>Pages, thèmes, CSS, menus, formulaires, articles, collections, modèles et réglages dans un seul fichier JSON. Les comptes, les réponses aux formulaires et les jetons d'API n'y sont pas.</p>
        <div className="row"><Button variant="primary" icon={<Download size={16} />} onClick={() => download(`/api/export?scope=site&media=${media ? 1 : 0}`)}>Exporter le site</Button><Toggle label="Inclure les images" checked={media} onChange={setMedia} /></div>
      </section>
      <section className="card">
        <h2>Importer un fichier</h2>
        <p>Site, page, thème, modèle, formulaire ou collection. Vous verrez les changements avant de les appliquer.</p>
        <label className="btn"><FileUp size={16} />{busy ? 'En cours…' : 'Choisir un fichier JSON'}<input type="file" accept=".json,application/json" className="sr" disabled={busy} onChange={(e) => { const f = e.target.files?.[0]; if (f) void read(f); e.target.value = ''; }} /></label>
      </section>
      <section className="card">
        <div className="row spread"><h2>Sauvegardes</h2><Button busy={busy} onClick={() => run(() => api.post('/api/backups'), 'Sauvegarde créée')}>Sauvegarder maintenant</Button></div>
        <p>Gardées dans la base, les 20 plus récentes. Une sauvegarde est créée avant chaque import. Les images n'en font pas partie.</p>
        <Loader query={backups}>
          {() => backups.data!.length ? <ul className="list">{backups.data!.map((b) => <li key={b._id}><span>{fmtDate(b.createdAt)} <small>{b.reason}, {fmtSize(b.size)}</small></span><div className="row"><Button variant="ghost" icon={<Download size={15} />} aria-label={`Télécharger la sauvegarde du ${fmtDate(b.createdAt)}`} onClick={() => download(`/api/backups/${b._id}`)} /><Button disabled={busy} onClick={async () => { if (await confirmAction({ title: 'Restaurer cette sauvegarde?', text: `Le contenu du site reviendra à son état du ${fmtDate(b.createdAt)}. L'état actuel est sauvegardé avant.`, action: 'Restaurer', danger: true })) await run(() => api.post(`/api/backups/${b._id}/restore`), 'Sauvegarde restaurée'); }}>Restaurer</Button></div></li>)}</ul> : <Empty>Aucune sauvegarde.</Empty>}
        </Loader>
      </section>
      <FullBackup />
      {file && (
        <Modal wide title={`Importer « ${file.name} »`} onClose={() => setFile(null)} footer={<><Button onClick={() => setFile(null)}>Annuler</Button><Button variant={mode === 'replace' ? 'danger' : 'primary'} busy={busy} onClick={apply}>Importer</Button></>}>
          <p>{NAMES[file.preview.scope]}, exporté le {fmtDate(file.preview.exportedAt)}.{file.preview.media > 0 && ` ${file.preview.media} image(s).`}</p>
          <table>
            <thead><tr><th>Contenu</th><th>Nouveaux</th><th>Déjà présents, différents</th><th>Identiques</th></tr></thead>
            <tbody>{file.preview.collections.filter((c) => c.added.length + c.conflicts.length + c.identical).map((c) => <tr key={c.name}><td>{NAMES[c.name]}</td><td>{c.added.join(', ') || '0'}</td><td>{c.conflicts.join(', ') || '0'}</td><td>{c.identical}</td></tr>)}</tbody>
          </table>
          <fieldset className="choices">
            <legend>Que faire du contenu actuel?</legend>
            <label><input type="radio" name="mode" checked={mode === 'overwrite'} onChange={() => setMode('overwrite')} /> Ajouter les nouveaux éléments et mettre à jour ceux qui diffèrent{conflicts > 0 && ` (${conflicts})`}{file.preview.settings && ', réglages compris'}</label>
            <label><input type="radio" name="mode" checked={mode === 'skip'} onChange={() => setMode('skip')} /> Ajouter les nouveaux éléments seulement</label>
            {file.preview.scope === 'site' && <label><input type="radio" name="mode" checked={mode === 'replace'} onChange={() => setMode('replace')} /> Remplacer tout le contenu du site</label>}
          </fieldset>
        </Modal>
      )}
    </>
  );
}
