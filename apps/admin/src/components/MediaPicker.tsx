import { FilePlus, FileText, ImagePlus, Trash2, Upload } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { MANAGERS, type MediaFolder, type MediaItem } from '@ologic/shared';
import { api, useApi, useCan } from '../api';
import { Button, Empty, Field, Loader, Modal, showError } from '../ui';
import { tr } from '../i18n';

const DEMO = ['collines', 'atelier', 'ville', 'formes', 'vagues', 'plante'].map((n) => ({ _id: n, url: `/assets/demo/${n}.svg`, filename: tr('{n} (exemple)', { n }) }));

const TYPES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/avif'];
// Les documents sont reconnus à leur extension : le type annoncé varie d'un système à l'autre.
const EXTENSIONS = ['.pdf', '.docx', '.xlsx', '.pptx', '.odt', '.ods', '.odp', '.zip'];
export type MediaKind = 'image' | 'file' | 'all';
const accepts = (kind: MediaKind, f: File) =>
  (kind !== 'file' && TYPES.includes(f.type)) || (kind !== 'image' && EXTENSIONS.some((e) => f.name.toLowerCase().endsWith(e)));
const ACCEPT: Record<MediaKind, string> = { image: TYPES.join(','), file: EXTENSIONS.join(','), all: [...TYPES, ...EXTENSIONS].join(',') };
const NOUNS: Record<MediaKind, string> = { image: tr('images'), file: tr('documents'), all: tr('fichiers') };
export const isImage = (m: MediaItem) => m.contentType.startsWith('image/');
/** Adresse d'affichage dans l'administration : sans le numéro, le navigateur montrerait l'ancien contenu. */
export const freshUrl = (m: { url: string; version?: number }) => (m.version ? `${m.url}?v=${m.version}` : m.url);
export const ACCEPTED_SIZE = 15 * 1024 * 1024;
/** Nombre de fichiers que le serveur accepte par envoi. */
const BATCH = 20;

/** Filtre par dossier des listes de choix : '' montre tout. Masqué tant qu'aucun dossier n'existe. */
function useFolderFilter() {
  const folders = useApi<MediaFolder[]>('media-folders').data ?? [];
  const [chosen, setChosen] = useState('');
  const folder = folders.some((f) => f._id === chosen) ? chosen : '';
  const select = folders.length > 0 && (
    <select className="folder-filter" aria-label={tr('Dossier')} value={folder} onChange={(e) => setChosen(e.target.value)}>
      <option value="">{tr('Tous les dossiers')}</option>
      {folders.map((f) => <option key={f._id} value={f._id}>{f.name}</option>)}
    </select>
  );
  return { folder: folder || undefined, select, inFolder: (m: MediaItem) => !folder || m.folder === folder };
}

/** Envoi commun au bouton et au glisser-déposer. */
function useUpload(kind: MediaKind, onDone?: (items: MediaItem[]) => void, folder?: string) {
  const client = useQueryClient();
  const upload = useMutation({
    mutationFn: async (files: File[]) => {
      const saved: MediaItem[] = [];
      for (let i = 0; i < files.length; i += BATCH) {
        const form = new FormData();
        for (const f of files.slice(i, i + BATCH)) form.append('file', f);
        saved.push(...(await api.post<MediaItem[]>(folder ? `/api/media?folder=${encodeURIComponent(folder)}` : '/api/media', form)));
      }
      return saved;
    },
    // Même après une erreur, les fichiers déjà enregistrés doivent apparaître.
    onSettled: () => client.invalidateQueries({ queryKey: ['media'] }),
  });
  const send = (files: File[]) => {
    const ok = files.filter((f) => accepts(kind, f) && f.size <= ACCEPTED_SIZE);
    const refused = files.filter((f) => !ok.includes(f));
    if (refused.length) showError(tr('Fichiers ignorés (format ou taille non acceptés) : {n}', { n: refused.map((f) => f.name).join(', ') }));
    if (ok.length) upload.mutate(ok, { onSuccess: onDone, onError: showError });
  };
  return { send, busy: upload.isPending };
}

export function UploadButton({ kind = 'image', onDone, folder }: { kind?: MediaKind; onDone?: (items: MediaItem[]) => void; folder?: string }) {
  const input = useRef<HTMLInputElement>(null);
  const { send, busy } = useUpload(kind, onDone, folder);
  return (
    <>
      <input ref={input} type="file" accept={ACCEPT[kind]} multiple hidden
        onChange={(e) => { // Copie nécessaire : vider le champ vide aussi sa FileList.
          const files = [...(e.target.files ?? [])];
          send(files); e.target.value = ''; }} />
      <Button variant="primary" icon={<Upload size={16} />} busy={busy} onClick={() => input.current?.click()}>{tr('Téléverser')}</Button>
    </>
  );
}

const hasFiles = (e: { dataTransfer: DataTransfer | null }) => e.dataTransfer?.types.includes('Files') ?? false;

/** Une image copiée arrive toujours sous le nom « image.png » : on la date pour la reconnaître. */
const named = (f: File) => {
  const ext = /^image\.([a-z]+)$/i.exec(f.name)?.[1];
  if (!ext) return f;
  const d = new Date();
  const two = (n: number) => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}-${two(d.getHours())}${two(d.getMinutes())}${two(d.getSeconds())}`;
  return new File([f], `${tr('image-collee')}-${stamp}.${ext}`, { type: f.type });
};

/** Zone où déposer des fichiers depuis l'ordinateur, ou coller une image copiée. */
export function DropZone({ kind = 'image', onDone, folder, children }: { kind?: MediaKind; onDone?: (items: MediaItem[]) => void; folder?: string; children: ReactNode }) {
  const canUpload = useCan(MANAGERS);
  const { send, busy } = useUpload(kind, onDone, folder);
  const [over, setOver] = useState(false);
  // Un fichier lâché à côté de la zone serait sinon ouvert par le navigateur, qui quitterait l'administration.
  useEffect(() => {
    const block = (e: DragEvent) => { if (hasFiles(e)) e.preventDefault(); };
    window.addEventListener('dragover', block);
    window.addEventListener('drop', block);
    return () => { window.removeEventListener('dragover', block); window.removeEventListener('drop', block); };
  }, []);
  // Coller (Ctrl+V) n'a pas de cible précise : on écoute la fenêtre. Un collage de texte n'est pas touché.
  const sendRef = useRef(send);
  sendRef.current = send;
  useEffect(() => {
    if (!canUpload || kind === 'file') return;
    const paste = (e: ClipboardEvent) => {
      const files = [...(e.clipboardData?.files ?? [])];
      if (!files.length) return;
      e.preventDefault();
      sendRef.current(files.map(named));
    };
    window.addEventListener('paste', paste);
    return () => window.removeEventListener('paste', paste);
  }, [canUpload, kind]);
  if (!canUpload) return children;
  return (
    <div className={`drop-zone${over ? ' drop-over' : ''}`} aria-busy={busy}
      onDragOver={(e) => { if (!hasFiles(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; setOver(true); }}
      // Passer d'un enfant à l'autre déclenche aussi dragleave : seul un départ de la zone compte.
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false); }}
      onDrop={(e) => { if (!hasFiles(e)) return; e.preventDefault(); setOver(false); send([...e.dataTransfer.files]); }}>
      <p className="drop-hint" role="status">{busy ? tr('Envoi en cours…') : over ? tr('Relâchez pour ajouter les {n}', { n: NOUNS[kind] }) : kind === 'file' ? tr('Glissez des {n} ici, ou utilisez « Téléverser ».', { n: NOUNS[kind] }) : tr('Glissez des {n} ici, collez une image copiée (Ctrl+V), ou utilisez « Téléverser ».', { n: NOUNS[kind] })}</p>
      {children}
    </div>
  );
}

export function MediaPicker({ onPick, onClose }: { onPick: (url: string) => void; onClose: () => void }) {
  const media = useApi<MediaItem[]>('media');
  const canUpload = useCan(MANAGERS);
  const { folder, select, inFolder } = useFolderFilter();
  const images = media.data?.filter((m) => isImage(m) && inFolder(m)) ?? [];
  const tile = (m: { _id: string; url: string; filename: string; version?: number }) => (
    <button key={m._id} type="button" className="media-tile" onClick={() => onPick(m.url)}><img src={freshUrl(m)} alt="" loading="lazy" /><span>{m.filename}</span></button>
  );
  return (
    <Modal title={tr('Choisir une image')} wide onClose={onClose} footer={canUpload && <UploadButton folder={folder} onDone={(items) => onPick(items[0].url)} />}>
      {select}
      <DropZone folder={folder} onDone={(items) => onPick(items[0].url)}>
        <Loader query={media}>{() => (images.length ? <div className="media-grid">{images.map(tile)}</div> : <Empty>{tr('Aucune image téléversée pour l\'instant.')}</Empty>)}</Loader>
      </DropZone>
      <h3>{tr('Images d\'exemple')}</h3>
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
            <Button icon={<ImagePlus size={16} />} aria-label={tr('Choisir une image')} title={tr('Choisir une image')} onClick={() => setOpen(true)} />
            {value && <Button icon={<Trash2 size={16} />} aria-label={tr('Retirer l\'image')} title={tr('Retirer l\'image')} onClick={() => onChange('')} />}
          </div>
          {open && <MediaPicker onClose={() => setOpen(false)} onPick={(url) => { onChange(url); setOpen(false); }} />}
        </div>
      )}
    </Field>
  );
}

function FilePicker({ onPick, onClose }: { onPick: (url: string) => void; onClose: () => void }) {
  const media = useApi<MediaItem[]>('media');
  const canUpload = useCan(MANAGERS);
  const { folder, select, inFolder } = useFolderFilter();
  const documents = media.data?.filter((m) => !isImage(m) && inFolder(m)) ?? [];
  return (
    <Modal title={tr('Choisir un document')} wide onClose={onClose} footer={canUpload && <UploadButton kind="file" folder={folder} onDone={(items) => onPick(items[0].url)} />}>
      {select}
      <DropZone kind="file" folder={folder} onDone={(items) => onPick(items[0].url)}>
        <Loader query={media}>{() => (documents.length ? (
          <div className="media-grid">
            {documents.map((m) => <button key={m._id} type="button" className="media-tile" onClick={() => onPick(m.url)}><FileText size={40} aria-hidden /><span>{m.filename}</span></button>)}
          </div>
        ) : <Empty>{tr('Aucun document téléversé pour l\'instant.')}</Empty>)}</Loader>
      </DropZone>
    </Modal>
  );
}

export function FileInput({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <Field label={label}>
      {(id) => (
        <div className="image-input">
          <div className="row">
            <input id={id} value={value} placeholder="/media/… ou https://…" onChange={(e) => onChange(e.target.value)} />
            <Button icon={<FilePlus size={16} />} aria-label={tr('Choisir un document')} title={tr('Choisir un document')} onClick={() => setOpen(true)} />
            {value && <Button icon={<Trash2 size={16} />} aria-label={tr('Retirer le document')} title={tr('Retirer le document')} onClick={() => onChange('')} />}
          </div>
          {open && <FilePicker onClose={() => setOpen(false)} onPick={(url) => { onChange(url); setOpen(false); }} />}
        </div>
      )}
    </Field>
  );
}
