import { Copy, FileText, Trash2 } from 'lucide-react';
import { useState } from 'react';
import type { MediaItem } from '@ologic/shared';
import { api, useAction, useApi, useCan } from '../api';
import { DropZone, isImage, UploadButton } from '../components/MediaPicker';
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
            <div className="media-grid">
              {media.data!.map((m) => (
                <figure key={m._id} className="media-tile">
                  {isImage(m) ? (
                    <button type="button" className="media-zoom" title={tr('Agrandir')} aria-label={tr('Agrandir {filename}', { filename: m.filename })} onClick={() => setViewed(m)}>
                      <img src={m.url} alt="" loading="lazy" />
                    </button>
                  ) : <FileText size={40} aria-hidden />}
                  <figcaption>{m.filename}<small>{fmtSize(m.size)}</small></figcaption>
                  <div className="row">
                    <Button variant="ghost" icon={<Copy size={15} />} title={tr('Copier l\'adresse')} aria-label={tr('Copier l\'adresse de {filename}', { filename: m.filename })} onClick={() => void copy(m.url)} />
                    {canEdit && <Button variant="ghost" icon={<Trash2 size={15} />} title={tr('Supprimer')} aria-label={tr('Supprimer {filename}', { filename: m.filename })} onClick={async () => { if (await confirmAction({ title: tr('Supprimer « {filename} »?', { filename: m.filename }), text: tr('Le fichier ne sera plus disponible dans les pages et les articles qui l\'utilisent.'), action: tr('Supprimer'), danger: true })) remove.mutate(m._id, { onError: showError }); }} />}
                  </div>
                </figure>
              ))}
            </div>
          )}
        </Loader>
      </DropZone>
      {viewed && (
        <Modal title={viewed.filename} wide onClose={() => setViewed(null)}>
          <img className="media-view" src={viewed.url} alt={viewed.filename} />
        </Modal>
      )}
    </>
  );
}
