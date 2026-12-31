import { Copy, FileText, Folder, FolderPlus, Pencil, RefreshCw, Trash2 } from 'lucide-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { MANAGERS, type FullBackupStatus, type MediaFolder, type MediaItem, type MediaUse } from '@ologic/shared';
import { api, useAction, useApi, useCan } from '../api';
import { ACCEPTED_SIZE, DropZone, freshUrl, isImage, UploadButton } from '../components/MediaPicker';
import { describeUse, MediaUses } from '../components/MediaUses';
import { Button, confirmAction, Empty, fmtSize, Loader, Modal, PageHead, showError, TextField, toast } from '../ui';
import { tr } from '../i18n';

const added = (items: MediaItem[]) => {
  const images = items.every(isImage);
  toast(items.length > 1 ? `${items.length} ${images ? tr('images ajoutées') : tr('fichiers ajoutés')}` : images ? tr('Image ajoutée') : tr('Fichier ajouté'));
};

/** `null` : tous les fichiers; '' : ceux qui ne sont dans aucun dossier. */
type View = string | null;

function NameModal({ title, label, initial, action, onSave, onClose }: { title: string; label: string; initial: string; action: string; onSave: (name: string) => Promise<unknown>; onClose: () => void }) {
  const [name, setName] = useState(initial);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (!name.trim() || busy) return;
    setBusy(true);
    try {
      await onSave(name.trim());
      onClose();
    } catch (e) {
      showError(e);
      setBusy(false);
    }
  };
  return (
    <Modal title={title} onClose={onClose} footer={<><Button onClick={onClose}>{tr('Annuler')}</Button><Button variant="primary" busy={busy} disabled={!name.trim()} onClick={() => void save()}>{action}</Button></>}>
      <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <TextField label={label} value={name} onChange={setName} autoFocus />
      </form>
    </Modal>
  );
}

export function Media() {
  const media = useApi<MediaItem[]>('media');
  const client = useQueryClient();
  const canEdit = useCan('web');
  // Les autres gestionnaires ajoutent des images à leur module, sans toucher à celles du site.
  const canUpload = useCan(MANAGERS);
  const admin = useCan('admin');
  const [cleaning, setCleaning] = useState(false);
  const [viewed, setViewed] = useState<MediaItem | null>(null);
  // Toujours relu : un contenu a pu changer depuis la dernière visite.
  const usage = useQuery({ queryKey: ['media', 'usage'], queryFn: () => api.get<Record<string, MediaUse[]>>('/api/media/usage'), staleTime: 0 });
  const [listed, setListed] = useState<MediaItem | null>(null);
  const [unused, setUnused] = useState(false);
  const usesOf = (m: MediaItem) => usage.data?.[m._id] ?? [];

  const folders = useApi<MediaFolder[]>('media-folders');
  const [chosenView, setView] = useState<View>(null);
  // Un dossier supprimé ailleurs ne doit pas laisser une vue vide sans issue.
  const current = folders.data?.find((f) => f._id === chosenView);
  const view: View = chosenView && !current ? null : chosenView;
  const folderOf = (m: MediaItem) => (folders.data?.some((f) => f._id === m.folder) ? m.folder! : '');
  const [picked, setPicked] = useState<string[]>([]);
  const [renamed, setRenamed] = useState<MediaItem | null>(null);
  const [folderForm, setFolderForm] = useState<'new' | 'rename' | null>(null);
  const [moving, setMoving] = useState(false);
  const shown = (media.data ?? []).filter((m) => (view === null || folderOf(m) === view) && (!unused || !usesOf(m).length));
  // Seuls les fichiers affichés sont déplacés : une sélection cachée par un filtre serait une surprise.
  const selection = shown.filter((m) => picked.includes(m._id));
  const show = (next: View) => { setView(next); setPicked([]); };
  const refresh = () => Promise.all(['media', 'media-folders'].map((k) => client.invalidateQueries({ queryKey: [k] })));

  const move = async (target: string) => {
    setMoving(true);
    try {
      for (const m of selection) await api.put(`/api/media/${m._id}`, { folder: target || null });
      toast(tr('Fichiers déplacés : {n}', { n: selection.length }));
      setPicked([]);
    } catch (e) {
      showError(e);
    } finally {
      await refresh();
      setMoving(false);
    }
  };
  const saveName = async (m: MediaItem, name: string) => {
    await api.put(`/api/media/${m._id}`, { name });
    await refresh();
  };
  const saveFolder = async (name: string) => {
    if (folderForm === 'rename') await api.put(`/api/media-folders/${view}`, { name });
    else {
      const folder = await api.post<MediaFolder>('/api/media-folders', { name });
      await refresh();
      // La sélection en cours est gardée : on peut aussitôt la déplacer dans le nouveau dossier.
      if (!selection.length) show(folder._id);
      return;
    }
    await refresh();
  };
  const removeFolder = async (folder: MediaFolder) => {
    if (!(await confirmAction({ title: tr('Supprimer le dossier « {name} »?', { name: folder.name }), text: tr('Ses fichiers ne sont pas supprimés : ils reviennent hors dossier.'), action: tr('Supprimer'), danger: true }))) return;
    try {
      await api.del(`/api/media-folders/${folder._id}`);
      show(null);
      await refresh();
    } catch (e) {
      showError(e);
    }
  };
  const chip = (value: View, label: string, count: number) => (
    <button key={value ?? '*'} type="button" className="folder-chip" aria-pressed={view === value} onClick={() => show(value)}>
      {value ? <Folder size={15} aria-hidden /> : null}{label} <small>{count}</small>
    </button>
  );

  /** Utilisations relues au moment de confirmer, et les cinq premières nommées. */
  const currentUses = async (m: MediaItem) => {
    const uses = (await api.get<Record<string, MediaUse[]>>('/api/media/usage'))[m._id] ?? [];
    const named = uses.slice(0, 5).map(describeUse).join(', ') + (uses.length > 5 ? ` ${tr('et {n} autres', { n: uses.length - 5 })}` : '');
    return { uses, named };
  };
  const confirmRemove = async (m: MediaItem) => {
    let found: Awaited<ReturnType<typeof currentUses>>;
    try {
      found = await currentUses(m);
    } catch (e) {
      return showError(e);
    }
    const { uses, named } = found;
    const text = uses.length ? tr('Ce fichier est utilisé ici : {list}. Il n\'y sera plus disponible.', { list: named }) : tr('Aucune utilisation trouvée dans le contenu du site.');
    if (await confirmAction({ title: tr('Supprimer « {filename} »?', { filename: m.filename }), text, action: tr('Supprimer'), danger: true })) remove.mutate(m._id, { onError: showError });
  };
  const remove = useAction((id: string) => api.del(`/api/media/${id}`), 'media');
  const replace = useAction(({ id, file }: { id: string; file: File }) => {
    const form = new FormData();
    form.append('file', file);
    return api.put<MediaItem>(`/api/media/${id}/content`, form);
  }, 'media');
  const confirmReplace = async (m: MediaItem, file: File) => {
    if (file.size > ACCEPTED_SIZE) return showError(tr('Fichiers ignorés (format ou taille non acceptés) : {n}', { n: file.name }));
    try {
      const { uses, named } = await currentUses(m);
      const where = uses.length ? tr('Le nouveau contenu paraîtra ici : {list}.', { list: named }) : tr('Aucune utilisation trouvée dans le contenu du site.');
      const text = `${where} ${tr('L’adresse et le nom du fichier sont conservés. L’ancien contenu sera perdu.')}`;
      if (!(await confirmAction({ title: tr('Remplacer « {filename} »?', { filename: m.filename }), text, action: tr('Remplacer'), danger: true }))) return;
      replace.mutate({ id: m._id, file }, { onSuccess: () => toast(tr('Fichier remplacé')), onError: showError });
    } catch (e) {
      showError(e);
    }
  };
  /** Champ créé au clic : seuls les fichiers du même type sont proposés. */
  const pickReplacement = (m: MediaItem) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = `.${m.filename.split('.').pop()},${m.contentType}`;
    input.onchange = () => { const file = input.files?.[0]; if (file) void confirmReplace(m, file); };
    input.click();
  };
  const clean = async () => {
    try {
      const { enabled } = await api.get<FullBackupStatus>('/api/full-backup');
      const text = `${tr('La position GPS et les autres métadonnées seront retirées des photos déjà enregistrées. C’est définitif.')} ${enabled ? tr('Une copie complète du site sera faite d’abord.') : tr('Aucune copie complète automatique n’est configurée : gardez vos originaux ailleurs.')}`;
      if (!(await confirmAction({ title: tr('Nettoyer les photos?'), text, action: tr('Nettoyer'), danger: true }))) return;
      setCleaning(true);
      const { cleaned, failed } = await api.post<{ cleaned: number; failed: number }>('/api/media/clean');
      toast(cleaned ? tr('Photos nettoyées : {n}', { n: cleaned }) : tr('Aucune photo à nettoyer'));
      if (failed) showError(tr('Photos non nettoyées : {n}. Consultez le journal du serveur.', { n: failed }));
      await client.invalidateQueries({ queryKey: ['media'] });
    } catch (e) {
      showError(e);
    } finally {
      setCleaning(false);
    }
  };
  const copy = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      toast(tr('Adresse copiée'));
    } catch {
      toast(url); // presse-papiers indisponible hors HTTPS : on affiche l'adresse
    }
  };
  return (
    <>
      <PageHead title={tr('Médias')} intro={tr('Images (JPEG, PNG, GIF, WebP, AVIF) et documents (PDF, DOCX, XLSX, PPTX, ODT, ODS, ODP, ZIP), 15 Mo au maximum.')}>{admin && <Button busy={cleaning} onClick={() => void clean()}>{tr('Nettoyer les photos')}</Button>}{canEdit && <Button icon={<FolderPlus size={16} />} onClick={() => setFolderForm('new')}>{tr('Nouveau dossier')}</Button>}{canUpload && <UploadButton kind="all" folder={view || undefined} onDone={added} />}</PageHead>
      {!!folders.data?.length && (
        <div className="folder-bar">
          {chip(null, tr('Tous'), media.data?.length ?? 0)}
          {chip('', tr('Hors dossier'), media.data?.filter((m) => !folderOf(m)).length ?? 0)}
          {folders.data.map((f) => chip(f._id, f.name, media.data?.filter((m) => m.folder === f._id).length ?? 0))}
          {canEdit && current && (
            <span className="row">
              <Button variant="ghost" icon={<Pencil size={15} />} title={tr('Renommer le dossier')} aria-label={tr('Renommer le dossier')} onClick={() => setFolderForm('rename')} />
              <Button variant="ghost" icon={<Trash2 size={15} />} title={tr('Supprimer le dossier')} aria-label={tr('Supprimer le dossier')} onClick={() => void removeFolder(current)} />
            </span>
          )}
        </div>
      )}
      <DropZone kind="all" folder={view || undefined} onDone={added}>
        <Loader query={media}>
          {() => !media.data!.length ? <Empty>{tr('Aucun fichier pour l\'instant.')}</Empty> : (
            <>
            {usage.data && <label className="media-filter"><input type="checkbox" checked={unused} onChange={(e) => setUnused(e.target.checked)} /> {tr('Inutilisés seulement')}</label>}
            {unused && media.data!.every((m) => usesOf(m).length) && <Empty>{tr('Tous les fichiers sont utilisés.')}</Empty>}
            {!shown.length && view !== null && !unused && <Empty>{tr('Ce dossier est vide : téléversez des fichiers ici, ou déplacez-en depuis « Tous ».')}</Empty>}
            {canEdit && !!folders.data?.length && selection.length > 0 && (
              <div className="row media-selection">
                <span>{tr('Sélectionnés : {n}', { n: selection.length })}</span>
                <select aria-label={tr('Déplacer vers')} value="*" disabled={moving} onChange={(e) => void move(e.target.value)}>
                  <option value="*" disabled>{tr('Déplacer vers')}…</option>
                  <option value="">{tr('Hors dossier')}</option>
                  {folders.data.map((f) => <option key={f._id} value={f._id}>{f.name}</option>)}
                </select>
                <Button variant="ghost" onClick={() => setPicked([])}>{tr('Annuler')}</Button>
              </div>
            )}
            <div className="media-grid">
              {shown.map((m) => (
                <figure key={m._id} className="media-tile">
                  {isImage(m) ? (
                    <button type="button" className="media-zoom" title={tr('Agrandir')} aria-label={tr('Agrandir {filename}', { filename: m.filename })} onClick={() => setViewed(m)}>
                      <img src={freshUrl(m)} alt="" loading="lazy" />
                    </button>
                  ) : <FileText size={40} aria-hidden />}
                  {canEdit && !!folders.data?.length && (
                    <input type="checkbox" className="media-pick" aria-label={tr('Sélectionner {filename}', { filename: m.filename })} checked={picked.includes(m._id)}
                      onChange={(e) => setPicked(e.target.checked ? [...picked, m._id] : picked.filter((id) => id !== m._id))} />
                  )}
                  <figcaption>{m.filename}<small>{fmtSize(m.size)}</small></figcaption>
                  {usage.data && (usesOf(m).length
                    ? <button type="button" className="media-uses" onClick={() => setListed(m)}>{tr('Utilisé : {n}', { n: usesOf(m).length })}</button>
                    : <span className="media-uses">{tr('Inutilisé')}</span>)}
                  <div className="row">
                    <Button variant="ghost" icon={<Copy size={15} />} title={tr('Copier l\'adresse')} aria-label={tr('Copier l\'adresse de {filename}', { filename: m.filename })} onClick={() => void copy(m.url)} />
                    {canEdit && <Button variant="ghost" icon={<Pencil size={15} />} title={tr('Renommer')} aria-label={tr('Renommer {filename}', { filename: m.filename })} onClick={() => setRenamed(m)} />}
                    {canEdit && <Button variant="ghost" icon={<RefreshCw size={15} />} title={tr('Remplacer')} aria-label={tr('Remplacer {filename}', { filename: m.filename })} busy={replace.isPending && replace.variables?.id === m._id} onClick={() => pickReplacement(m)} />}
                    {canEdit && <Button variant="ghost" icon={<Trash2 size={15} />} title={tr('Supprimer')} aria-label={tr('Supprimer {filename}', { filename: m.filename })} onClick={() => void confirmRemove(m)} />}
                  </div>
                </figure>
              ))}
            </div>
            </>
          )}
        </Loader>
      </DropZone>
      {renamed && (
        <NameModal title={tr('Renommer « {filename} »', { filename: renamed.filename })} label={tr('Nouveau nom')} initial={renamed.filename.replace(/\.[^.]*$/, '')} action={tr('Renommer')}
          onSave={(name) => saveName(renamed, name)} onClose={() => setRenamed(null)} />
      )}
      {folderForm && (
        <NameModal title={folderForm === 'new' ? tr('Nouveau dossier') : tr('Renommer le dossier')} label={tr('Nom du dossier')} initial={folderForm === 'rename' ? current?.name ?? '' : ''}
          action={folderForm === 'new' ? tr('Créer') : tr('Renommer')} onSave={saveFolder} onClose={() => setFolderForm(null)} />
      )}
      {listed && (
        <Modal title={tr('Utilisations de « {filename} »', { filename: listed.filename })} onClose={() => setListed(null)}>
          <MediaUses uses={usesOf(listed)} />
        </Modal>
      )}
      {viewed && (
        <Modal title={viewed.filename} wide onClose={() => setViewed(null)}>
          <img className="media-view" src={freshUrl(viewed)} alt={viewed.filename} />
        </Modal>
      )}
    </>
  );
}
