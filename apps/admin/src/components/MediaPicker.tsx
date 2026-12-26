import { ImagePlus, Trash2, Upload } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { MediaItem } from '@ologic/shared';
import { api, useApi, useCan } from '../api';
import { Button, Empty, Field, Loader, Modal, showError } from '../ui';

const DEMO = ['collines', 'atelier', 'ville', 'formes', 'vagues', 'plante'].map((n) => ({ _id: n, url: `/assets/demo/${n}.svg`, filename: `${n} (exemple)` }));

const TYPES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/avif'];
const MAX_SIZE = 15 * 1024 * 1024;
/** Nombre de fichiers que le serveur accepte par envoi. */
const BATCH = 20;

/** Envoi commun au bouton et au glisser-déposer. */
function useUpload(onDone?: (items: MediaItem[]) => void) {
  const client = useQueryClient();
  const upload = useMutation({
    mutationFn: async (files: File[]) => {
      const saved: MediaItem[] = [];
      for (let i = 0; i < files.length; i += BATCH) {
        const form = new FormData();
        for (const f of files.slice(i, i + BATCH)) form.append('file', f);
        saved.push(...(await api.post<MediaItem[]>('/api/media', form)));
      }
      return saved;
    },
    // Même après une erreur, les fichiers déjà enregistrés doivent apparaître.
    onSettled: () => client.invalidateQueries({ queryKey: ['media'] }),
  });
  const send = (files: File[]) => {
    const ok = files.filter((f) => TYPES.includes(f.type) && f.size <= MAX_SIZE);
    const refused = files.filter((f) => !ok.includes(f));
    if (refused.length) showError(`Fichiers ignorés (format ou taille non acceptés) : ${refused.map((f) => f.name).join(', ')}`);
    if (ok.length) upload.mutate(ok, { onSuccess: onDone, onError: showError });
  };
  return { send, busy: upload.isPending };
}

export function UploadButton({ onDone }: { onDone?: (items: MediaItem[]) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const { send, busy } = useUpload(onDone);
  return (
    <>
      <input ref={input} type="file" accept={TYPES.join(',')} multiple hidden
        onChange={(e) => { // Copie nécessaire : vider le champ vide aussi sa FileList.
          const files = [...(e.target.files ?? [])];
          send(files); e.target.value = ''; }} />
      <Button variant="primary" icon={<Upload size={16} />} busy={busy} onClick={() => input.current?.click()}>Téléverser</Button>
    </>
  );
}

const hasFiles = (e: { dataTransfer: DataTransfer | null }) => e.dataTransfer?.types.includes('Files') ?? false;

/** Zone où déposer des images depuis l'ordinateur. */
export function DropZone({ onDone, children }: { onDone?: (items: MediaItem[]) => void; children: ReactNode }) {
  const canUpload = useCan('ecriture');
  const { send, busy } = useUpload(onDone);
  const [over, setOver] = useState(false);
  // Un fichier lâché à côté de la zone serait sinon ouvert par le navigateur, qui quitterait l'administration.
  useEffect(() => {
    const block = (e: DragEvent) => { if (hasFiles(e)) e.preventDefault(); };
    window.addEventListener('dragover', block);
    window.addEventListener('drop', block);
    return () => { window.removeEventListener('dragover', block); window.removeEventListener('drop', block); };
  }, []);
  if (!canUpload) return children;
  return (
    <div className={`drop-zone${over ? ' drop-over' : ''}`} aria-busy={busy}
      onDragOver={(e) => { if (!hasFiles(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; setOver(true); }}
      // Passer d'un enfant à l'autre déclenche aussi dragleave : seul un départ de la zone compte.
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false); }}
      onDrop={(e) => { if (!hasFiles(e)) return; e.preventDefault(); setOver(false); send([...e.dataTransfer.files]); }}>
      <p className="drop-hint" role="status">{busy ? 'Envoi en cours…' : over ? 'Relâchez pour ajouter les images' : 'Glissez des images ici, ou utilisez « Téléverser ».'}</p>
      {children}
    </div>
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
      <DropZone onDone={(items) => onPick(items[0].url)}>
        <Loader query={media}>{() => (media.data!.length ? <div className="media-grid">{media.data!.map(tile)}</div> : <Empty>Aucune image téléversée pour l'instant.</Empty>)}</Loader>
      </DropZone>
      <h3>Images d'exemple</h3>
      <div className="media-grid">{DEMO.map(tile)}</div>
    </Modal>
  );
}

export function ImageInput({ label, help, value, onChange }: { label: string; help?: string; value: string; onChange: (v: string) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <Field label={label} help={help}>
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
