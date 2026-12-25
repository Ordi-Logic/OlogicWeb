import { ImagePlus, Trash2, Upload } from 'lucide-react';
import { useRef, useState } from 'react';
import type { MediaItem } from '@ologic/shared';
import { api, useAction, useApi, useCan } from '../api';
import { Button, Empty, Field, Loader, Modal, showError } from '../ui';

const DEMO = ['collines', 'atelier', 'ville', 'formes', 'vagues', 'plante'].map((n) => ({ _id: n, url: `/assets/demo/${n}.svg`, filename: `${n} (exemple)` }));

export function UploadButton({ onDone }: { onDone?: (items: MediaItem[]) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const upload = useAction((files: File[]) => {
    const form = new FormData();
    for (const f of files) form.append('file', f);
    return api.post<MediaItem[]>('/api/media', form);
  }, 'media');
  return (
    <>
      <input ref={input} type="file" accept="image/jpeg,image/png,image/gif,image/webp,image/avif" multiple hidden
        onChange={(e) => { // Copie nécessaire : vider le champ vide aussi sa FileList.
          const files = [...(e.target.files ?? [])];
          if (files.length) upload.mutate(files, { onSuccess: onDone, onError: showError }); e.target.value = ''; }} />
      <Button variant="primary" icon={<Upload size={16} />} busy={upload.isPending} onClick={() => input.current?.click()}>Téléverser</Button>
    </>
  );
}

export function MediaPicker({ onPick, onClose }: { onPick: (url: string) => void; onClose: () => void }) {
  const media = useApi<MediaItem[]>('media');
  const canUpload = useCan('ecriture');
  const tile = (m: { _id: string; url: string; filename: string }) => (
    <button key={m._id} type="button" className="media-tile" onClick={() => onPick(m.url)}><img src={m.url} alt="" loading="lazy" /><span>{m.filename}</span></button>
  );
  return (
    <Modal title="Choisir une image" wide onClose={onClose} footer={canUpload && <UploadButton onDone={(items) => onPick(items[0].url)} />}>
      <Loader query={media}>{() => (media.data!.length ? <div className="media-grid">{media.data!.map(tile)}</div> : <Empty>Aucune image téléversée pour l'instant.</Empty>)}</Loader>
      <h3>Images d'exemple</h3>
      <div className="media-grid">{DEMO.map(tile)}</div>
    </Modal>
  );
}

export function ImageInput({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <Field label={label}>
      {(id) => (
        <div className="image-input">
          {value && <img src={value} alt="" />}
          <div className="row">
            <input id={id} value={value} placeholder="/media/… ou https://…" onChange={(e) => onChange(e.target.value)} />
            <Button icon={<ImagePlus size={16} />} aria-label="Choisir une image" title="Choisir une image" onClick={() => setOpen(true)} />
            {value && <Button icon={<Trash2 size={16} />} aria-label="Retirer l'image" title="Retirer l'image" onClick={() => onChange('')} />}
          </div>
          {open && <MediaPicker onClose={() => setOpen(false)} onPick={(url) => { onChange(url); setOpen(false); }} />}
        </div>
      )}
    </Field>
  );
}
