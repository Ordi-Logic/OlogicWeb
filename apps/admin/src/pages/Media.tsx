import { Copy, FileText, Trash2 } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import type { MediaItem, MediaUse } from '@ologic/shared';
import { api, useAction, useApi, useCan } from '../api';
import { DropZone, isImage, UploadButton } from '../components/MediaPicker';
import { describeUse, MediaUses } from '../components/MediaUses';
import { Button, confirmAction, Empty, fmtSize, Loader, Modal, PageHead, showError, toast } from '../ui';
import { tr } from '../i18n';

const added = (items: MediaItem[]) => {
  const images = items.every(isImage);
  toast(items.length > 1 ? `${items.length} ${images ? tr('images ajoutées') : tr('fichiers ajoutés')}` : images ? tr('Image ajoutée') : tr('Fichier ajouté'));
};

export function Media() {
  const media = useApi<MediaItem[]>('media');
  const canEdit = useCan('ecriture');
  const [viewed, setViewed] = useState<MediaItem | null>(null);
  // Toujours relu : un contenu a pu changer depuis la dernière visite.
  const usage = useQuery({ queryKey: ['media', 'usage'], queryFn: () => api.get<Record<string, MediaUse[]>>('/api/media/usage'), staleTime: 0 });
  const [listed, setListed] = useState<MediaItem | null>(null);
  const [unused, setUnused] = useState(false);
  const usesOf = (m: MediaItem) => usage.data?.[m._id] ?? [];

  const confirmRemove = async (m: MediaItem) => {
    let uses: MediaUse[];
    try {
      uses = (await api.get<Record<string, MediaUse[]>>('/api/media/usage'))[m._id] ?? [];
    } catch (e) {
      return showError(e);
    }
    const named = uses.slice(0, 5).map(describeUse).join(', ') + (uses.length > 5 ? ` ${tr('et {n} autres', { n: uses.length - 5 })}` : '');
    const text = uses.length ? tr('Ce fichier est utilisé ici : {list}. Il n\'y sera plus disponible.', { list: named }) : tr('Aucune utilisation trouvée dans le contenu du site.');
    if (await confirmAction({ title: tr('Supprimer « {filename} »?', { filename: m.filename }), text, action: tr('Supprimer'), danger: true })) remove.mutate(m._id, { onError: showError });
  };
  const remove = useAction((id: string) => api.del(`/api/media/${id}`), 'media');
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
      <PageHead title={tr('Médias')} intro={tr('Images (JPEG, PNG, GIF, WebP, AVIF) et documents (PDF, DOCX, XLSX, PPTX, ODT, ODS, ODP, ZIP), 15 Mo au maximum.')}>{canEdit && <UploadButton kind="all" onDone={added} />}</PageHead>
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
                      <img src={m.url} alt="" loading="lazy" />
                    </button>
                  ) : <FileText size={40} aria-hidden />}
                  <figcaption>{m.filename}<small>{fmtSize(m.size)}</small></figcaption>
                  {usage.data && (usesOf(m).length
                    ? <button type="button" className="media-uses" onClick={() => setListed(m)}>{tr('Utilisé : {n}', { n: usesOf(m).length })}</button>
                    : <span className="media-uses">{tr('Inutilisé')}</span>)}
                  <div className="row">
                    <Button variant="ghost" icon={<Copy size={15} />} title={tr('Copier l\'adresse')} aria-label={tr('Copier l\'adresse de {filename}', { filename: m.filename })} onClick={() => void copy(m.url)} />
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
          <img className="media-view" src={viewed.url} alt={viewed.filename} />
        </Modal>
      )}
    </>
  );
}
