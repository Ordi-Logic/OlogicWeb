import { Copy, Trash2 } from 'lucide-react';
import type { MediaItem } from '@ologic/shared';
import { api, useAction, useApi, useCan } from '../api';
import { DropZone, UploadButton } from '../components/MediaPicker';
import { Button, confirmAction, Empty, fmtSize, Loader, PageHead, showError, toast } from '../ui';

const added = (items: unknown[]) => toast(items.length > 1 ? `${items.length} images ajoutées` : 'Image ajoutée');

export function Media() {
  const media = useApi<MediaItem[]>('media');
  const canEdit = useCan('ecriture');
  const remove = useAction((id: string) => api.del(`/api/media/${id}`), 'media');
  const copy = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      toast('Adresse copiée');
    } catch {
      toast(url); // presse-papiers indisponible hors HTTPS : on affiche l'adresse
    }
  };
  return (
    <>
      <PageHead title="Médias" intro="Images JPEG, PNG, GIF, WebP ou AVIF, 15 Mo au maximum.">{canEdit && <UploadButton onDone={added} />}</PageHead>
      <DropZone onDone={added}>
        <Loader query={media}>
          {() => !media.data!.length ? <Empty>Aucune image pour l'instant.</Empty> : (
            <div className="media-grid">
              {media.data!.map((m) => (
                <figure key={m._id} className="media-tile">
                  <img src={m.url} alt="" loading="lazy" />
                  <figcaption>{m.filename}<small>{fmtSize(m.size)}</small></figcaption>
                  <div className="row">
                    <Button variant="ghost" icon={<Copy size={15} />} title="Copier l'adresse" aria-label={`Copier l'adresse de ${m.filename}`} onClick={() => void copy(m.url)} />
                    {canEdit && <Button variant="ghost" icon={<Trash2 size={15} />} title="Supprimer" aria-label={`Supprimer ${m.filename}`} onClick={async () => { if (await confirmAction({ title: `Supprimer « ${m.filename} »?`, text: "L'image disparaîtra aussi des pages et des articles qui l'utilisent.", action: 'Supprimer', danger: true })) remove.mutate(m._id, { onError: showError }); }} />}
                  </div>
                </figure>
              ))}
            </div>
          )}
        </Loader>
      </DropZone>
    </>
  );
}
