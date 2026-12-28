import { ChevronRight } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';

const KEY = 'ol-admin-nav';

/** Catégories ouvertes ou fermées par la personne, gardées dans ce navigateur. */
function choices(): Record<string, boolean> {
  try {
    return (JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, boolean> | null) ?? {};
  } catch {
    return {};
  }
}

/** Catégorie rétractable de la barre latérale. Sans choix enregistré, `defaultOpen` décide. */
export function NavGroup({ id, title, defaultOpen, children }: { id: string; title: string; defaultOpen: boolean; children: ReactNode }) {
  const list = useId();
  const [choice, setChoice] = useState(() => choices()[id]);
  const open = choice ?? defaultOpen;
  const toggle = () => {
    localStorage.setItem(KEY, JSON.stringify({ ...choices(), [id]: !open }));
    setChoice(!open);
  };
  return (
    <div className="nav-group">
      <h2><button type="button" aria-expanded={open} aria-controls={list} onClick={toggle}>{title}<ChevronRight size={14} aria-hidden="true" /></button></h2>
      <div id={list} className="nav-items" hidden={!open}>{children}</div>
    </div>
  );
}
