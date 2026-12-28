import { useApi, useCan } from '../api';
import { Button, Empty, fmtDate, Loader, Modal } from '../ui';
import { tr } from '../i18n';

/** Versions publiées d'une page ou d'un article. `url` : leur liste, sous `/api/`. */
export function Revisions({ url, action, onClose, onRestore }: { url: string; action: string; onClose: () => void; onRestore: (rev: string) => void }) {
  const list = useApi<{ _id: string; publishedAt: string; by: string }[]>(url);
  const canEdit = useCan('ecriture');
  return (
    <Modal title={tr('Versions publiées')} onClose={onClose}>
      <Loader query={list}>
        {() => list.data!.length ? (
          <ul className="list">{list.data!.map((r) => <li key={r._id}><span>{fmtDate(r.publishedAt)} <small>{r.by}</small></span>{canEdit && <Button onClick={() => onRestore(r._id)}>{action}</Button>}</li>)}</ul>
        ) : <Empty>{tr('Chaque publication sera conservée ici.')}</Empty>}
      </Loader>
    </Modal>
  );
}
