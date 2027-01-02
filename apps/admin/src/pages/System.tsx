import { useQueryClient } from '@tanstack/react-query';
import { Download, FileUp, Mail, Pencil, Plus, ShieldOff, Trash2 } from 'lucide-react';
import { toDataURL } from 'qrcode';
import { useState } from 'react';
import { ANY_MODULE, BUILTIN_VARS, hasRole, ROLE_LABELS, type FullBackupStatus, type ImportPreview, type LicenseStatus, type PublicUser, type Role, type Settings, type UpdateStatus, LANG_NAMES, mainLang, otherLang } from '@ologic/shared';
import { api, useAction, useApi, useCan, useUser, type PageSummary } from '../api';
import { GoogleCalendarCard } from '../components/GoogleCalendarCard';
import { MailCard, PublicUrlCard } from '../components/MailCard';
import { ImageInput } from '../components/MediaPicker';
import { Button, confirmAction, download, Empty, fmtDate, fmtSize, Loader, Modal, PageHead, SelectField, showError, TextArea, TextField, toast, Toggle } from '../ui';
import { AiCard } from '../components/AiCard';
import { tr, trx, locale } from '../i18n';
import { LangSelect } from '../components/LangSelect';
import { ThemeSelect } from '../components/ThemeSelect';
import { saveFailed, useDraft, useFormDialog, useUnsaved } from '../components/Unsaved';
import { ProNotice } from '../components/ProNotice';
import { RoleTree } from '../components/RoleTree';

/* ---------- Utilisateurs ---------- */
const roleNames = (roles: Role[]) => roles.map((r) => tr(ROLE_LABELS[r])).join(', ');
type InviteMode = 'password' | 'link';
type Invited = PublicUser & { emailSent: boolean; temporaryPassword?: string };

/** Les façons d'inviter selon ce que le serveur peut envoyer. */
function useInviteModes() {
  const mail = useApi<{ configured: boolean; links: boolean }>('mail');
  const links = Boolean(mail.data?.configured && mail.data.links);
  return {
    mail: Boolean(mail.data?.configured),
    options: [{ value: 'password', label: tr('Mot de passe temporaire') }, ...(links ? [{ value: 'link', label: tr('Lien d’activation') }] : [])],
  };
}
const inviteHelp = (mode: InviteMode, mail: boolean) =>
  mode === 'link' ? tr('La personne reçoit un lien, valable 7 jours, pour choisir son mot de passe.')
    : mail ? tr('Envoyé par courriel, valable 7 jours et remplacé à la première connexion.')
      : tr('L’envoi de courriels n’est pas configuré : le mot de passe s’affichera ici, à transmettre vous-même.');

function UserForm({ user, onClose, onInvited }: { user: PublicUser | null; onClose: () => void; onInvited: (r: Invited) => void }) {
  const [d, setD] = useState({ name: user?.name ?? '', email: user?.email ?? '', phone: user?.phone ?? '', roles: user?.roles ?? (['web'] as Role[]), password: '' });
  const [access, setAccess] = useState<InviteMode | 'manual'>('password');
  const modes = useInviteModes();
  const save = useAction((b: typeof d) => (user ? api.put(`/api/users/${user._id}`, b) : api.post<Invited>('/api/users', access === 'manual' ? b : { ...b, password: '', invite: access })), 'users', 'me');
  const submit = () => {
    if (!save.isPending) save.mutate(d, { onSuccess: (r) => { if (!user && access !== 'manual') onInvited(r as Invited); else toast(tr('Utilisateur enregistré')); onClose(); }, onError: showError });
  };
  const { close } = useFormDialog(d, onClose, submit);
  return (
    <Modal title={user ? tr('Modifier {name}', { name: user.name }) : tr('Nouvel utilisateur')} onClose={close} footer={<><Button onClick={close}>{tr('Annuler')}</Button><Button variant="primary" busy={save.isPending} onClick={submit}>{tr('Enregistrer')}</Button></>}>
      <TextField label={tr('Nom')} value={d.name} onChange={(name) => setD({ ...d, name })} />
      <TextField label={tr('Courriel')} type="email" value={d.email} onChange={(email) => setD({ ...d, email })} />
      <TextField label={tr('Téléphone')} type="tel" help={tr('Facultatif.')} value={d.phone} onChange={(phone) => setD({ ...d, phone })} />
      <RoleTree value={d.roles} onChange={(roles) => setD({ ...d, roles })} />
      {!user && <SelectField label={tr('Premier accès')} value={access} onChange={(v) => setAccess(v as InviteMode | 'manual')} options={[...modes.options, { value: 'manual', label: tr('Choisir le mot de passe') }]} help={access === 'manual' ? undefined : inviteHelp(access, modes.mail)} />}
      {(user || access === 'manual') && <TextField label={user ? tr('Nouveau mot de passe') : tr('Mot de passe')} type="password" autoComplete="new-password" help={user ? tr('Laissez vide pour ne pas le changer. Le changer déconnecte l\'utilisateur.') : tr('Au moins 10 caractères.')} value={d.password} onChange={(password) => setD({ ...d, password })} />}
    </Modal>
  );
}
function Reinvite({ user, onClose, onInvited }: { user: PublicUser; onClose: () => void; onInvited: (r: Invited) => void }) {
  const [mode, setMode] = useState<InviteMode>('password');
  const modes = useInviteModes();
  const send = useAction(() => api.post<Invited>(`/api/users/${user._id}/invite`, { mode }), 'users');
  return (
    <Modal title={tr('Renvoyer l’invitation à {name}', { name: user.name })} onClose={onClose} footer={<><Button onClick={onClose}>{tr('Annuler')}</Button><Button variant="primary" busy={send.isPending} onClick={() => send.mutate(undefined, { onSuccess: (r) => { onInvited(r); onClose(); }, onError: showError })}>{tr('Renvoyer')}</Button></>}>
      <SelectField label={tr('Premier accès')} value={mode} onChange={(v) => setMode(v as InviteMode)} options={modes.options} help={inviteHelp(mode, modes.mail)} />
      <p>{tr('L’invitation précédente ne sera plus valable.')}</p>
    </Modal>
  );
}
export function Users() {
  const users = useApi<PublicUser[]>('users');
  const me = useUser();
  const [form, setForm] = useState<PublicUser | 'new' | null>(null);
  const [reinvite, setReinvite] = useState<PublicUser | null>(null);
  const [secret, setSecret] = useState<Invited | null>(null);
  const invited = (r: Invited) => {
    if (r.temporaryPassword) setSecret(r);
    else if (r.emailSent) toast(tr('Invitation envoyée à {email}', { email: r.email }));
    else showError(new Error(tr('Le compte est enregistré, mais le courriel n’est pas parti. Renvoyez l’invitation.')));
  };
  const remove = useAction((id: string) => api.del(`/api/users/${id}`), 'users');
  const reset2fa = useAction((id: string) => api.del(`/api/users/${id}/totp`), 'users');
  const approve = useAction((id: string) => api.post(`/api/users/${id}/approve`), 'users');
  // Les demandes à traiter en premier.
  const list = [...(users.data ?? [])].sort((a, b) => Number(b.status === 'pending') - Number(a.status === 'pending'));
  const waiting = list.filter((u) => u.status === 'pending').length;
  return (
    <>
      <PageHead title={tr('Utilisateurs')}><Button variant="primary" icon={<Plus size={16} />} onClick={() => setForm('new')}>{tr('Nouvel utilisateur')}</Button></PageHead>
      <Loader query={users}>
        {() => (
          <>
          {waiting > 0 && <p role="status">{waiting === 1 ? tr('1 compte attend votre approbation.') : tr('{waiting} comptes attendent votre approbation.', { waiting })}</p>}
          <table>
            <thead><tr><th>{tr('Nom')}</th><th>{tr('Courriel')}</th><th>{tr('Téléphone')}</th><th>{tr('Rôles')}</th><th>{tr('Dernière connexion')}</th><th><span className="sr">{tr('Actions')}</span></th></tr></thead>
            <tbody>{list.map((u) => <tr key={u._id}><td>{u.name}{u._id === me?._id && <span className="tag">{tr('Vous')}</span>}{u.totp && <span className="tag tag-ok">2FA</span>}{u.status === 'pending' && <span className="tag">{tr('À approuver')}</span>}{u.status === 'unconfirmed' && <span className="tag">{tr('Courriel non confirmé')}</span>}{u.invited && <span className="tag">{tr('Invitation en attente')}</span>}</td><td>{u.email}</td><td>{u.phone ? <a href={`tel:${u.phone.split(/[a-z#]/i)[0].replace(/[^+\d]/g, '')}`}>{u.phone}</a> : '—'}</td><td>{roleNames(u.roles)}</td><td>{fmtDate(u.lastLoginAt)}</td><td className="row-actions">{u.status === 'pending' && <Button variant="primary" aria-label={tr('Approuver {name}', { name: u.name })} onClick={() => approve.mutate(u._id, { onSuccess: () => toast(tr('Compte approuvé')), onError: showError })}>{tr('Approuver')}</Button>}<Button variant="ghost" icon={<Pencil size={15} />} aria-label={tr('Modifier {name}', { name: u.name })} onClick={() => setForm(u)} />{u.invited && u._id !== me?._id && <Button variant="ghost" icon={<Mail size={15} />} title={tr('Renvoyer l’invitation')} aria-label={tr('Renvoyer l’invitation à {name}', { name: u.name })} onClick={() => setReinvite(u)} />}{u.totp && u._id !== me?._id && <Button variant="ghost" icon={<ShieldOff size={15} />} title={tr('Retirer la double authentification')} aria-label={tr('Retirer la double authentification de {name}', { name: u.name })} onClick={async () => { if (await confirmAction({ title: tr('Retirer la double authentification de {name}?', { name: u.name }), text: tr('Le mot de passe suffira pour se connecter. À faire seulement si le téléphone et les codes de secours sont perdus.'), action: tr('Retirer'), danger: true })) reset2fa.mutate(u._id, { onError: showError }); }} />}{u._id !== me?._id && <Button variant="ghost" icon={<Trash2 size={15} />} aria-label={tr('Supprimer {name}', { name: u.name })} onClick={async () => { if (await confirmAction({ title: tr('Supprimer {name}?', { name: u.name }), text: tr('Ce compte ne pourra plus se connecter. Le contenu créé est conservé.'), action: tr('Supprimer'), danger: true })) remove.mutate(u._id, { onError: showError }); }} />}</td></tr>)}</tbody>
          </table>
          </>
        )}
      </Loader>
      {form && <UserForm user={form === 'new' ? null : form} onClose={() => setForm(null)} onInvited={invited} />}
      {reinvite && <Reinvite user={reinvite} onClose={() => setReinvite(null)} onInvited={invited} />}
      {secret && (
        <Modal title={tr('Mot de passe temporaire de {name}', { name: secret.name })} onClose={() => setSecret(null)} footer={<Button variant="primary" onClick={() => setSecret(null)}>{tr('Fermer')}</Button>}>
          <p>{tr('Aucun courriel n’est parti. Transmettez ce mot de passe à {email} : il ne sera plus affiché.', { email: secret.email })}</p>
          <p><code className="secret">{secret.temporaryPassword}</code></p>
          <p>{tr('Il est valable 7 jours et devra être remplacé à la première connexion.')}</p>
        </Modal>
      )}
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
    if (active) disable.mutate(undefined, { onSuccess: () => { toast(tr('Double authentification désactivée')); reset(); setRecovery(null); }, onError: showError });
    else if (pending) enable.mutate(undefined, { onSuccess: (r) => { setRecovery(r.recoveryCodes); reset(); }, onError: showError });
    else setup.mutate(undefined, { onSuccess: setPending, onError: showError });
  };
  return (
    <form className="card narrow" onSubmit={(e) => { e.preventDefault(); submit(); }}>
      <h2>{tr('Double authentification')}</h2>
      <p>{active ? tr('Active. La connexion demande un code de votre application en plus du mot de passe.') : tr('Ajoute à la connexion un code à 6 chiffres donné par une application d’authentification.')}</p>
      {recovery && (
        <div role="status">
          <p><strong>{tr('Notez ces codes de secours maintenant : ils ne seront plus affichés.')}</strong> {tr('Chacun remplace une fois le code de l’application.')}</p>
          <ul className="recovery-codes">{recovery.map((c) => <li key={c}><code>{c}</code></li>)}</ul>
        </div>
      )}
      {pending && (
        <>
          <p>{tr('Lisez ce code avec votre application, ou saisissez la clé')} <code className="secret">{pending.secret}</code>{tr(', puis entrez le code affiché.')}</p>
          <img src={pending.qr} width={200} height={200} alt={tr('Code QR de la double authentification')} />
          <TextField label={tr('Code de vérification')} inputMode="numeric" autoComplete="one-time-code" required value={code} onChange={setCode} />
        </>
      )}
      {!pending && <TextField label={tr('Votre mot de passe')} type="password" autoComplete="current-password" required value={password} onChange={setPassword} />}
      <div className="row">
        <Button type="submit" variant={active ? 'danger' : 'primary'} busy={setup.isPending || enable.isPending || disable.isPending}>{active ? tr('Désactiver') : pending ? tr('Confirmer') : tr('Activer')}</Button>
        {pending && <Button onClick={reset}>{tr('Annuler')}</Button>}
      </div>
    </form>
  );
}

export function Account() {
  const me = useUser();
  const [d, setD] = useState({ current: '', password: '', again: '' });
  const save = useAction(() => api.post('/api/auth/password', { current: d.current, password: d.password }));
  const mismatch = d.again !== '' && d.again !== d.password;
  return (
    <>
      <PageHead title={tr('Mon compte')} intro={me && tr('{name}, {email}. Rôles : {n}.', { name: me.name, email: me.email, n: roleNames(me.roles) })} />
      <form className="card narrow" onSubmit={(e) => { e.preventDefault(); save.mutate(undefined, { onSuccess: () => { toast(tr('Mot de passe changé. Vos autres sessions sont fermées.')); setD({ current: '', password: '', again: '' }); }, onError: showError }); }}>
        <h2>{tr('Changer le mot de passe')}</h2>
        <TextField label={tr('Mot de passe actuel')} type="password" autoComplete="current-password" required value={d.current} onChange={(current) => setD({ ...d, current })} />
        <TextField label={tr('Nouveau mot de passe')} type="password" autoComplete="new-password" minLength={10} required help={tr('Au moins 10 caractères.')} value={d.password} onChange={(password) => setD({ ...d, password })} />
        <TextField label={tr('Répéter le nouveau mot de passe')} type="password" autoComplete="new-password" required help={mismatch ? tr('Les deux mots de passe diffèrent.') : undefined} value={d.again} onChange={(again) => setD({ ...d, again })} />
        <Button type="submit" variant="primary" busy={save.isPending} disabled={!d.password || d.password !== d.again}>{tr('Changer le mot de passe')}</Button>
      </form>
      <div className="card narrow"><LangSelect onChoose={(language) => api.put('/api/auth/language', { language }).catch(showError)} /><ThemeSelect /></div>
      {me && <TwoFactor active={me.totp} />}
      {me && hasRole(me.roles, ANY_MODULE) && <AiCard />}
    </>
  );
}

/* ---------- Réglages ---------- */
/** Rien n'est demandé à GitHub tant que l'administrateur n'a pas cliqué. */
function Updates() {
  const check = useAction(() => api.get<UpdateStatus>('/api/update'));
  const latest = check.data?.latest;
  const license = useApi<LicenseStatus>('license');
  const supportUntil = license.data?.supportUntil;
  /** Publiée après la fin des mises à jour incluses : elle tournerait sans le Pro. */
  const beyond = Boolean(latest?.newer !== false && supportUntil && latest?.publishedAt && Date.parse(latest.publishedAt) > Date.parse(supportUntil));
  return (
    <section className="card narrow">
      <h2>{tr('Mises à jour')}</h2>
      <p>{tr('Compare la version installée à la dernière Release publiée sur GitHub. Rien n\'est installé.')}</p>
      <Button busy={check.isPending} onClick={() => check.mutate(undefined)}>{tr('Vérifier les mises à jour')}</Button>
      <div role="status">
        {check.isError && <p>{check.error.message}</p>}
        {check.data && !latest && <p>{tr('Version installée :')} {check.data.current}{tr('. Aucune Release n\'est publiée pour le moment.')}</p>}
        {check.data && latest && (
          <>
            <p>
              {latest.newer === true && <strong>{tr('La version')} {latest.version} {tr('est disponible.')} </strong>}
              {latest.newer === false && <strong>{tr('OlogicWeb est à jour.')} </strong>}
              {latest.newer === null && <strong>{tr('Dernière Release :')} {latest.version}. </strong>}
              {tr('Version installée :')} {check.data.current}.
            </p>
            {beyond && <p role="alert">{tr('Cette version est publiée après la fin de vos mises à jour incluses : une fois installée, les fonctions Pro seraient verrouillées.')}</p>}
            {latest.newer !== false && (
              <>
                <h3>{latest.name}{latest.publishedAt && <small> {fmtDate(latest.publishedAt)}</small>}</h3>
                {latest.notes && <p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{latest.notes}</p>}
                <p><a href={latest.url} target="_blank" rel="noopener noreferrer">{tr('Voir la Release sur GitHub')}</a></p>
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
      <h2>{tr('Espace membre')}</h2>
      <ProNotice feature="members" />
      <p>{tr('Les membres se connectent sur')} <a href="/espace-membre/connexion" target="_blank" rel="noreferrer">/espace-membre/connexion</a> {tr('et voient le contenu réservé.')}</p>
      <Toggle label={tr('Inscription libre')} checked={settings.registration} onChange={onChange} />
      <p className="hint">{tr('Un administrateur approuve chaque compte dans « Utilisateurs ». Avec l\'envoi de courriels, le visiteur confirme d\'abord son adresse.')}</p>
      {mail.data && !(mail.data.configured && mail.data.links) && <p role="alert">{tr('Sans serveur d’envoi ni adresse publique du site (onglet « Courriels et agenda »), les adresses des inscrits ne sont pas vérifiées et « Mot de passe oublié » reste fermé.')}</p>}
    </fieldset>
  );
}

/** Textes du site dans la seconde langue; un champ vide reprend celui de la langue principale. */
function SecondLanguage({ settings, disabled, onChange }: { settings: Settings; disabled: boolean; onChange: (translations: Settings['translations']) => void }) {
  const second = otherLang(mainLang(settings));
  const own = settings.translations[second] ?? { siteName: '', description: '', variables: {} };
  const set = (patch: Partial<typeof own>) => onChange({ ...settings.translations, [second]: { ...own, ...patch } });
  return (
    <fieldset className="plain card narrow" disabled={disabled}>
      <h2>{tr('Version : {lang}', { lang: LANG_NAMES[second] })}</h2>
      <TextField label={tr('Nom du site')} value={own.siteName} placeholder={settings.siteName} onChange={(siteName) => set({ siteName })} />
      <TextArea label={tr('Description')} value={own.description} onChange={(description) => set({ description })} />
      {settings.variables.filter((v) => v.name).map((v) => <TextField key={v.name} label={`{{${v.name}}}`} value={own.variables[v.name] ?? ''} placeholder={v.value} onChange={(value) => set({ variables: { ...own.variables, [v.name]: value } })} />)}
    </fieldset>
  );
}

function Variables({ settings, disabled, onChange }: { settings: Settings; disabled: boolean; onChange: (patch: Partial<Settings>) => void }) {
  const list = settings.variables;
  const set = (i: number, patch: Partial<Settings['variables'][number]>) => onChange({ variables: list.map((v, n) => (n === i ? { ...v, ...patch } : v)) });
  return (
    <fieldset className="plain card narrow" disabled={disabled}>
      <h2>{tr('Variables')}</h2>
      <p>{tr('Écrivez')} <code>{'{{nom}}'}</code> {tr('dans le texte d\'un bloc pour y placer une valeur. Fournies :')} {Object.keys(BUILTIN_VARS).map((n) => `{{${n}}}`).join(', ')}.</p>
      <SelectField label={tr('Fuseau horaire')} help={tr('Pour la date et l\'heure.')} value={settings.timeZone} options={[{ value: '', label: tr('Celui du serveur') }, ...Intl.supportedValuesOf('timeZone').map((z) => ({ value: z, label: z }))]} onChange={(timeZone) => onChange({ timeZone })} />
      {list.map((v, i) => (
        <fieldset key={i} className="item">
          <legend>{v.name ? `{{${v.name}}}` : tr('Nouvelle variable')}</legend>
          <TextField label={tr('Nom')} help={tr('Minuscules, chiffres et _. Exemple : telephone')} value={v.name} onChange={(name) => set(i, { name })} />
          <TextField label={tr('Valeur')} value={v.value} onChange={(value) => set(i, { value })} />
          <Button icon={<Trash2 size={14} />} onClick={() => onChange({ variables: list.filter((_, n) => n !== i) })}>{tr('Retirer')}</Button>
        </fieldset>
      ))}
      <Button icon={<Plus size={14} />} onClick={() => onChange({ variables: [...list, { name: '', value: '' }] })}>{tr('Ajouter une variable')}</Button>
    </fieldset>
  );
}

export function SettingsPage() {
  const settings = useApi<Settings>('settings');
  return <Loader query={settings}>{() => <SettingsForm settings={settings.data!} />}</Loader>;
}

/** Langues proposées pour le site; une autre se saisit par son code. */
const SITE_LANGUAGES = ['fr-CA', 'fr-FR', 'fr-BE', 'fr-CH', 'fr', 'en-CA', 'en-US', 'en-GB', 'en'];

function SiteLanguage({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [other, setOther] = useState(!SITE_LANGUAGES.includes(value));
  const names = new Intl.DisplayNames([locale], { type: 'language', languageDisplay: 'standard' });
  const label = (code: string) => { const name = names.of(code) ?? code; return name.charAt(0).toUpperCase() + name.slice(1); };
  return (
    <>
      <SelectField label={tr('Langue du site')} value={other ? 'other' : value} options={[...SITE_LANGUAGES.map((code) => ({ value: code, label: label(code) })), { value: 'other', label: tr('Autre…') }]} onChange={(next) => { setOther(next === 'other'); if (next !== 'other') onChange(next); }} />
      {other && <TextField label={tr('Code de la langue')} help={tr('Exemples : es, de, pt-BR.')} value={value} onChange={onChange} />}
    </>
  );
}

type SettingsTab = 'general' | 'visiteurs' | 'variables' | 'connexions' | 'mises-a-jour';

function SettingsForm({ settings }: { settings: Settings }) {
  // L'onglet suit l'adresse après « # » : on peut le mettre en favori ou y renvoyer.
  const [tab, setTab] = useState(() => window.location.hash.slice(1) || 'general');
  const pages = useApi<PageSummary[]>('pages');
  const admin = useCan('admin');
  const { d, setD, dirty, rev, saved, reload } = useDraft(settings);
  const save = useAction((s: Settings) => api.put<Settings>('/api/settings', s), 'settings', 'editor');
  const submit = (updatedAt = d.updatedAt) => {
    if (!admin || save.isPending) return;
    save.mutate({ ...d, updatedAt }, { onSuccess: (s) => { saved(s, d); toast(tr('Réglages enregistrés')); }, onError: (e) => void saveFailed(e, submit, async () => reload(await api.get<Settings>('/api/settings'))) });
  };
  useUnsaved(dirty, () => submit());
  const home = pages.data?.find((p) => p._id === d.homePageId);
  const tabs: [SettingsTab, string][] = [['general', tr('Général')], ['visiteurs', tr('Visiteurs et membres')], ['variables', tr('Variables')]];
  if (admin) tabs.push(['connexions', tr('Courriels et agenda')], ['mises-a-jour', tr('Mises à jour')]);
  const shown = tabs.some(([id]) => id === tab) ? tab : 'general';
  return (
    <>
      <PageHead title={tr('Réglages')}>{admin && <Button variant="primary" busy={save.isPending} disabled={!dirty} onClick={() => submit()}>{tr('Enregistrer')}</Button>}</PageHead>
      {dirty && <p className="hint" role="status">{tr('Modifications non enregistrées.')}</p>}
      <div className="tabs settings-tabs" role="tablist">
        {tabs.map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={shown === id} onClick={() => { setTab(id); window.history.replaceState(window.history.state, '', `#${id}`); }}>{label}</button>)}
      </div>
      {/* Les onglets restent montés : une saisie en cours n'est pas perdue en changeant d'onglet. */}
      <div role="tabpanel" hidden={shown !== 'general'}>
      <fieldset key={rev} className="plain card narrow" disabled={!admin}>
        <TextField label={tr('Nom du site')} value={d.siteName} onChange={(siteName) => setD({ ...d, siteName })} />
        <TextArea label={tr('Description')} help={tr('Utilisée par les moteurs de recherche pour la page d\'accueil.')} value={d.description} onChange={(description) => setD({ ...d, description })} />
        <SelectField label={tr('Page d\'accueil')} value={d.homePageId} help={home && !home.published ? tr('Cette page n\'est pas publiée : l\'accueil du site affichera « Page introuvable ».') : undefined} options={(pages.data ?? []).filter((p) => p.kind === 'page' && !p.translationOf).map((p) => ({ value: p._id, label: p.title }))} onChange={(homePageId) => setD({ ...d, homePageId })} />
        <SiteLanguage value={d.language} onChange={(language) => setD({ ...d, language })} />
        <ImageInput label={tr('Icône du site')} value={d.favicon} onChange={(favicon) => setD({ ...d, favicon })} />
        <Toggle label={tr('Site bilingue')} checked={d.bilingual} onChange={(bilingual) => setD({ ...d, bilingual })} />
        <p className="hint">{tr('Le site est offert en français et en anglais : les pages, articles, menus et blocs modèles se traduisent depuis leurs listes.')}</p>
      </fieldset>
      {d.bilingual && <SecondLanguage key={`langue-${rev}`} settings={d} disabled={!admin} onChange={(translations) => setD({ ...d, translations })} />}
      </div>
      <div role="tabpanel" hidden={shown !== 'visiteurs'}>
      <fieldset key={`visiteurs-${rev}`} className="plain card narrow" disabled={!admin}>
        <h2>{tr('Vie privée et commentaires')}</h2>
        <SelectField label={tr('Commentaires sous les articles')} help={tr('Chaque commentaire paraît après approbation, dans « Commentaires ».')} value={d.comments ?? 'off'} options={[{ value: 'off', label: tr('Désactivés') }, { value: 'members', label: tr('Personnes connectées seulement') }, { value: 'all', label: tr('Tout le monde') }]} onChange={(comments) => setD({ ...d, comments: comments as Settings['comments'] })} />
        <Toggle label={tr('Mesurer la fréquentation')} checked={d.statistics !== false} onChange={(statistics) => setD({ ...d, statistics })} />
        <Toggle label={tr('Retirer la position GPS et les métadonnées des photos téléversées')} checked={!d.keepPhotoMetadata} onChange={(strip) => setD({ ...d, keepPhotoMetadata: !strip })} />
        <p className="hint">{tr('Sans témoins ni adresses IP. Les résultats sont dans « Statistiques ».')}</p>
      </fieldset>
      <Members key={`membres-${rev}`} settings={d} disabled={!admin} onChange={(registration) => setD({ ...d, registration })} />
      </div>
      <div role="tabpanel" hidden={shown !== 'variables'}>
        <Variables key={`variables-${rev}`} settings={d} disabled={!admin} onChange={(patch) => setD({ ...d, ...patch })} />
      </div>
      {admin && <div role="tabpanel" hidden={shown !== 'connexions'}><PublicUrlCard /><MailCard /><GoogleCalendarCard /></div>}
      {admin && <div role="tabpanel" hidden={shown !== 'mises-a-jour'}><Updates /></div>}
    </>
  );
}

/* ---------- Import et export ---------- */
const NAMES: Record<string, string> = { site: tr('Site complet'), themes: tr('Thèmes'), categories: tr('Catégories'), menus: tr('Menus'), forms: tr('Formulaires'), polls: tr('Sondages'), contentTypes: tr('Collections'), entries: tr('Entrées'), dataSources: tr('Sources d\'API'), blockTemplates: tr('Blocs modèles'), templates: tr('Modèles de page'), posts: tr('Articles'), pages: tr('Pages'), products: tr('Produits') };
interface Backup { _id: string; createdAt: string; size: number; reason: string }

function FullBackup() {
  const status = useApi<FullBackupStatus>('full-backup');
  return (
    <section className="card">
      <h2>{tr('Copie complète du serveur')}</h2>
      <p>{tr('Tout le site, images, comptes et réponses aux formulaires compris, dans un dossier du serveur.')}</p>
      <Loader query={status}>
        {() => {
          const s = status.data!;
          if (!s.enabled) return <Empty>{tr('Désactivée. Indiquez BACKUP_DIR dans .env pour l’activer.')}</Empty>;
          return (
            <>
              <p>{s.lastAt ? tr('Dernière copie : {n}. {count} conservée(s).', { n: fmtDate(s.lastAt), count: s.count }) : tr('Aucune copie pour le moment.')} {s.everyHours ? tr('Une copie est faite toutes les {everyHours} h.', { everyHours: s.everyHours }) : tr('Copie manuelle seulement (npm run backup).')}</p>
              {s.error && <p className="error" role="alert">{tr('La dernière tentative a échoué :')} {s.error}</p>}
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
      throw new Error(tr('Ce fichier n\'est pas du JSON valide.'));
    }
    const preview = await api.post<ImportPreview>('/api/import/preview', data);
    setMode('overwrite');
    setFile({ name: f.name, data, preview });
  });
  const conflicts = file?.preview.collections.reduce((n, c) => n + c.conflicts.length, 0) ?? 0;
  const apply = async () => {
    if (mode === 'replace' && !(await confirmAction({ title: tr('Remplacer tout le contenu du site?'), text: tr('Le contenu actuel sera effacé, puis remplacé par celui du fichier. Une sauvegarde est créée avant.'), action: tr('Remplacer'), danger: true }))) return;
    await run(async () => {
      await api.post('/api/import', { file: file!.data, mode: mode === 'replace' ? 'replace' : 'merge', onConflict: mode === 'skip' ? 'skip' : 'overwrite' });
      setFile(null);
    }, tr('Import terminé'));
  };
  return (
    <>
      <PageHead title={tr('Import et export')} />
      <section className="card">
        <h2>{tr('Exporter le site')}</h2>
        <p>{tr('Pages, thèmes, CSS, menus, formulaires, articles, collections, modèles et réglages dans un seul fichier JSON. Les comptes, les réponses aux formulaires et les jetons d\'API n\'y sont pas.')}</p>
        <div className="row"><Button variant="primary" icon={<Download size={16} />} onClick={() => download(`/api/export?scope=site&media=${media ? 1 : 0}`)}>{tr('Exporter le site')}</Button><Toggle label={tr('Inclure les images')} checked={media} onChange={setMedia} /></div>
      </section>
      <section className="card">
        <h2>{tr('Importer un fichier')}</h2>
        <p>{tr('Site, page, thème, modèle, formulaire ou collection. Vous verrez les changements avant de les appliquer.')}</p>
        <label className="btn"><FileUp size={16} />{busy ? tr('En cours…') : tr('Choisir un fichier JSON')}<input type="file" accept=".json,application/json" className="sr" disabled={busy} onChange={(e) => { const f = e.target.files?.[0]; if (f) void read(f); e.target.value = ''; }} /></label>
      </section>
      <section className="card">
        <div className="row spread"><h2>{tr('Sauvegardes')}</h2><Button busy={busy} onClick={() => run(() => api.post('/api/backups'), tr('Sauvegarde créée'))}>{tr('Sauvegarder maintenant')}</Button></div>
        <p>{tr('Gardées dans la base, les 20 plus récentes. Une sauvegarde est créée avant chaque import. Les images n\'en font pas partie.')}</p>
        <Loader query={backups}>
          {() => backups.data!.length ? <ul className="list">{backups.data!.map((b) => <li key={b._id}><span>{fmtDate(b.createdAt)} <small>{trx(b.reason)}, {fmtSize(b.size)}</small></span><div className="row"><Button variant="ghost" icon={<Download size={15} />} aria-label={tr('Télécharger la sauvegarde du {n}', { n: fmtDate(b.createdAt) })} onClick={() => download(`/api/backups/${b._id}`)} /><Button disabled={busy} onClick={async () => { if (await confirmAction({ title: tr('Restaurer cette sauvegarde?'), text: tr('Le contenu du site reviendra à son état du {n}. L\'état actuel est sauvegardé avant.', { n: fmtDate(b.createdAt) }), action: tr('Restaurer'), danger: true })) await run(() => api.post(`/api/backups/${b._id}/restore`), tr('Sauvegarde restaurée')); }}>{tr('Restaurer')}</Button></div></li>)}</ul> : <Empty>{tr('Aucune sauvegarde.')}</Empty>}
        </Loader>
      </section>
      <FullBackup />
      {file && (
        <Modal wide title={tr('Importer « {name} »', { name: file.name })} onClose={() => setFile(null)} footer={<><Button onClick={() => setFile(null)}>{tr('Annuler')}</Button><Button variant={mode === 'replace' ? 'danger' : 'primary'} busy={busy} onClick={apply}>{tr('Importer')}</Button></>}>
          <p>{NAMES[file.preview.scope]}{tr(', exporté le')} {fmtDate(file.preview.exportedAt)}.{file.preview.media > 0 && tr(' {media} image(s).', { media: file.preview.media })}</p>
          <table>
            <thead><tr><th>{tr('Contenu')}</th><th>{tr('Nouveaux')}</th><th>{tr('Déjà présents, différents')}</th><th>{tr('Identiques')}</th></tr></thead>
            <tbody>{file.preview.collections.filter((c) => c.added.length + c.conflicts.length + c.identical).map((c) => <tr key={c.name}><td>{NAMES[c.name]}</td><td>{c.added.join(', ') || '0'}</td><td>{c.conflicts.join(', ') || '0'}</td><td>{c.identical}</td></tr>)}</tbody>
          </table>
          <fieldset className="choices">
            <legend>{tr('Que faire du contenu actuel?')}</legend>
            <label><input type="radio" name="mode" checked={mode === 'overwrite'} onChange={() => setMode('overwrite')} /> {tr('Ajouter les nouveaux éléments et mettre à jour ceux qui diffèrent')}{conflicts > 0 && ` (${conflicts})`}{file.preview.settings && tr(', réglages compris')}</label>
            <label><input type="radio" name="mode" checked={mode === 'skip'} onChange={() => setMode('skip')} /> {tr('Ajouter les nouveaux éléments seulement')}</label>
            {file.preview.scope === 'site' && <label><input type="radio" name="mode" checked={mode === 'replace'} onChange={() => setMode('replace')} /> {tr('Remplacer tout le contenu du site')}</label>}
          </fieldset>
        </Modal>
      )}
    </>
  );
}
