import { ChevronRight } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import { local } from '../storage';

const KEY = 'ol-admin-nav';

/** Catégories ouvertes ou fermées par la personne, gardées dans ce navigateur. */
function choices(): Record<string, boolean> {
  try {
    return (JSON.parse(local.get(KEY) ?? '{}') as Record<string, boolean> | null) ?? {};
  } catch {
    return {};
  }
}

/** Catégorie rétractable de la barre latérale. Sans choix enregistré, `defaultOpen` décide. En barre d'icônes (`mini`), tout reste affiché. */
export function NavGroup({ id, title, defaultOpen, mini, children }: { id: string; title: string; defaultOpen: boolean; mini: boolean; children: ReactNode }) {
  const list = useId();
  const [choice, setChoice] = useState(() => choices()[id]);
  const open = choice ?? defaultOpen;
  const toggle = () => {
    local.set(KEY, JSON.stringify({ ...choices(), [id]: !open }));
    setChoice(!open);
  };
  return (
    <div className="nav-group">
      <h2 hidden={mini}><button type="button" aria-expanded={open} aria-controls={list} onClick={toggle}>{title}<ChevronRight size={14} aria-hidden="true" /></button></h2>
      <div id={list} className="nav-items" hidden={!mini && !open}>{children}</div>
    </div>
  );
}
