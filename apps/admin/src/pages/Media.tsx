import { Copy, FileText, RefreshCw, Trash2 } from 'lucide-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import type { FullBackupStatus, MediaItem, MediaUse } from '@ologic/shared';
import { api, useAction, useApi, useCan } from '../api';
import { ACCEPTED_SIZE, DropZone, freshUrl, isImage, UploadButton } from '../components/MediaPicker';
import { describeUse, MediaUses } from '../components/MediaUses';
import { Button, confirmAction, Empty, fmtSize, Loader, Modal, PageHead, showError, toast } from '../ui';
import { tr } from '../i18n';

const added = (items: MediaItem[]) => {
  const images = items.every(isImage);
  toast(items.length > 1 ? `${items.length} ${images ? tr('images ajoutées') : tr('fichiers ajoutés')}` : images ? tr('Image ajoutée') : tr('Fichier ajouté'));
};

export function Media() {
  const media = useApi<MediaItem[]>('media');
  const client = useQueryClient();
  const canEdit = useCan('ecriture');
  const admin = useCan('admin');
  const [cleaning, setCleaning] = useState(false);
  const [viewed, setViewed] = useState<MediaItem | null>(null);
  // Toujours relu : un contenu a pu changer depuis la dernière visite.
  const usage = useQuery({ queryKey: ['media', 'usage'], queryFn: () => api.get<Record<string, MediaUse[]>>('/api/media/usage'), staleTime: 0 });
  const [listed, setListed] = useState<MediaItem | null>(null);
  const [unused, setUnused] = useState(false);
  const usesOf = (m: MediaItem) => usage.data?.[m._id] ?? [];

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
      <PageHead title={tr('Médias')} intro={tr('Images (JPEG, PNG, GIF, WebP, AVIF) et documents (PDF, DOCX, XLSX, PPTX, ODT, ODS, ODP, ZIP), 15 Mo au maximum.')}>{admin && <Button busy={cleaning} onClick={() => void clean()}>{tr('Nettoyer les photos')}</Button>}{canEdit && <UploadButton kind="all" onDone={added} />}</PageHead>
      <DropZone kind="all" onDone={added}>
        <Loader query={media}>
          {() => !media.data!.length ? <Empty>{tr('Aucun fichier pour l\'instant.')}</Empty> : (
            <>
            {usage.data && <label className="media-filter"><input type="checkbox" checked={unused} onChange={(e) => setUnused(e.target.checked)} /> {tr('Inutilisés seulement')}</label>}
            {unused && media.data!.every((m) => usesOf(m).length) && <Empty>{tr('Tous les fichiers sont utilisés.')}</Empty>}
            <div className="media-grid">
              {media.data!.filter((m) => !unused || !usesOf(m).length).map((m) => (
                <figure key={m._id} className="media-tile">
                  {isImage(m) ? (
                    <button type="button" className="media-zoom" title={tr('Agrandir')} aria-label={tr('Agrandir {filename}', { filename: m.filename })} onClick={() => setViewed(m)}>
                      <img src={freshUrl(m)} alt="" loading="lazy" />
                    </button>
                  ) : <FileText size={40} aria-hidden />}
                  <figcaption>{m.filename}<small>{fmtSize(m.size)}</small></figcaption>
                  {usage.data && (usesOf(m).length
                    ? <button type="button" className="media-uses" onClick={() => setListed(m)}>{tr('Utilisé : {n}', { n: usesOf(m).length })}</button>
                    : <span className="media-uses">{tr('Inutilisé')}</span>)}
                  <div className="row">
                    <Button variant="ghost" icon={<Copy size={15} />} title={tr('Copier l\'adresse')} aria-label={tr('Copier l\'adresse de {filename}', { filename: m.filename })} onClick={() => void copy(m.url)} />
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
