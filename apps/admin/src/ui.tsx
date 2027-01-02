import { X } from 'lucide-react';
import { useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { create } from 'zustand';
import { tr, locale } from './i18n';

export function Button({ variant = 'default', icon, children, busy, className = '', ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'default' | 'primary' | 'danger' | 'ghost'; icon?: ReactNode; busy?: boolean }) {
  return (
    <button type="button" {...rest} disabled={rest.disabled || busy} aria-busy={busy || undefined} className={`btn btn-${variant} ${children ? '' : 'btn-icon'} ${className}`}>
      {icon}
      {children}
    </button>
  );
}

/** Étiquette, aide et contrôle associés; l'identifiant est passé au contrôle. */
export function Field({ label, help, error, children }: { label: string; help?: ReactNode; error?: string; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children(id)}
      {help && <small>{help}</small>}
      {error && <small className="error">{error}</small>}
    </div>
  );
}
type InputProps = Omit<React.InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value'>;
export const TextField = ({ label, help, value, onChange, ...rest }: InputProps & { label: string; help?: ReactNode; value: string; onChange: (v: string) => void }) => (
  <Field label={label} help={help}>{(id) => <input id={id} {...rest} value={value} onChange={(e) => onChange(e.target.value)} />}</Field>
);
export const TextArea = ({ label, help, value, onChange, rows = 3, disabled }: { label: string; help?: ReactNode; value: string; rows?: number; disabled?: boolean; onChange: (v: string) => void }) => (
  <Field label={label} help={help}>{(id) => <textarea id={id} rows={rows} disabled={disabled} value={value} onChange={(e) => onChange(e.target.value)} />}</Field>
);
export const SelectField = ({ label, help, value, onChange, options, disabled }: { label: string; help?: ReactNode; value: string; onChange: (v: string) => void; options: { value: string; label: string }[]; disabled?: boolean }) => (
  <Field label={label} help={help}>
    {(id) => (
      <select id={id} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
        {!options.some((o) => o.value === value) && <option value={value}>{value ? tr('(introuvable : {value})', { value }) : tr('Choisir…')}</option>}
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    )}
  </Field>
);
export const Toggle = ({ label, checked, onChange, disabled }: { label: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) => (
  <label className="toggle"><input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} /> {label}</label>
);
export function NumberField({ label, value, onChange, min, max, help }: { label: string; value: number; onChange: (v: number) => void; min?: number; max?: number; help?: ReactNode }) {
  // Le texte en cours de frappe : borner à chaque touche empêcherait de taper « 500 » quand le minimum est 160.
  const [text, setText] = useState<string | null>(null);
  const parse = (raw: string) => (raw === '' || !Number.isFinite(Number(raw)) ? null : Math.round(Number(raw)));
  const clamp = (n: number) => Math.min(max ?? n, Math.max(min ?? n, n));
  return (
    <Field label={label} help={help}>
      {(id) => (
        <input id={id} type="number" min={min} max={max} value={text ?? value}
          onChange={(e) => {
            setText(e.target.value);
            const n = parse(e.target.value);
            if (n !== null && n === clamp(n)) onChange(n);
          }}
          onBlur={() => {
            const n = text === null ? null : parse(text);
            if (n !== null && clamp(n) !== value) onChange(clamp(n));
            setText(null);
          }} />
      )}
    </Field>
  );
}

export function Modal({ title, onClose, children, footer, wide }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    if (!d.open) d.showModal();
  }, []);
  return (
    <dialog ref={ref} className={wide ? 'modal modal-wide' : 'modal'} aria-label={title} onCancel={(e) => { if (e.target !== ref.current) return; e.preventDefault(); onClose(); }} onMouseDown={(e) => e.target === ref.current && onClose()}
      // Après quelques Échap de suite, le navigateur ferme sans demander : la fenêtre est rouverte, et `onClose` décide.
      onClose={(e) => { if (e.target !== ref.current || ref.current.open || !ref.current.isConnected) return; ref.current.showModal(); onClose(); }}>
      <div className="modal-box">
        <header><h2>{title}</h2><Button variant="ghost" icon={<X size={18} />} aria-label={tr('Fermer')} onClick={onClose} /></header>
        <div className="modal-body">{children}</div>
        {footer && <footer>{footer}</footer>}
      </div>
    </dialog>
  );
}

/* ---------- Messages et confirmations ---------- */
type Answer = 'ok' | 'other' | null;
interface Ask { title: string; text: string; action: string; /** Troisième choix, à côté d'« Annuler ». */ other?: string; danger?: boolean; resolve: (answer: Answer) => void }
const useFeedback = create<{ toasts: { id: number; text: string; kind: 'ok' | 'error' }[]; ask: Ask | null }>(() => ({ toasts: [], ask: null }));
let nextToast = 1;
export function toast(text: string, kind: 'ok' | 'error' = 'ok') {
  const id = nextToast++;
  useFeedback.setState((s) => ({ toasts: [...s.toasts.slice(-3), { id, text, kind }] }));
  setTimeout(() => dismiss(id), kind === 'error' ? 9000 : 3500);
}
const dismiss = (id: number) => useFeedback.setState((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
export const showError = (e: unknown) => toast(e instanceof Error ? e.message : String(e), 'error');
export const askChoice = (o: Omit<Ask, 'resolve'>) => new Promise<Answer>((resolve) => useFeedback.setState({ ask: { ...o, resolve } }));
export const confirmAction = (o: Omit<Ask, 'resolve' | 'other'>) => askChoice(o).then((a) => a === 'ok');

export function Feedback() {
  const { toasts, ask } = useFeedback();
  const answer = (a: Answer) => {
    ask?.resolve(a);
    useFeedback.setState({ ask: null });
  };
  return (
    <>
      {ask && (
        <Modal title={ask.title} onClose={() => answer(null)} footer={<><Button onClick={() => answer(null)}>{tr('Annuler')}</Button>{ask.other && <Button onClick={() => answer('other')}>{ask.other}</Button>}<Button variant={ask.danger ? 'danger' : 'primary'} onClick={() => answer('ok')}>{ask.action}</Button></>}>
          <p>{ask.text}</p>
        </Modal>
      )}
      <div className="toasts" role="status" popover="manual" ref={(el) => { if (el?.isConnected && toasts.length) { el.hidePopover(); el.showPopover(); } }}>
        {toasts.map((t) => <div key={t.id} className={`toast toast-${t.kind}`}><span>{t.text}</span><button type="button" aria-label={tr('Fermer le message')} onClick={() => dismiss(t.id)}><X size={14} /></button></div>)}
      </div>
    </>
  );
}

/* ---------- Mise en page ---------- */
export const PageHead = ({ title, children, intro }: { title: string; children?: ReactNode; intro?: ReactNode }) => (
  <header className="page-head"><div><h1>{title}</h1>{intro && <p>{intro}</p>}</div><div className="actions">{children}</div></header>
);
/** Carte réductible; `defaultOpen` ne vaut qu'à son apparition. Le contenu reste monté : la saisie est gardée. */
export function Section({ title, defaultOpen = false, children }: { title: string; defaultOpen?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <details className="card section" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary><h2>{title}</h2></summary>
      <div className="section-body">{children}</div>
    </details>
  );
}
export const Empty = ({ children }: { children: ReactNode }) => <div className="empty">{children}</div>;
export function Loader({ query, children }: { query: { isPending: boolean; error: Error | null; data?: unknown }; children: () => ReactNode }) {
  // Un rafraîchissement raté ne doit pas faire disparaître ce qui est affiché, ni la saisie en cours.
  if (query.error && query.data === undefined) return <Empty>{query.error.message}</Empty>;
  if (query.isPending) return <p className="loading">{tr('Chargement…')}</p>;
  return <>{children()}</>;
}
/** Écran rafraîchi tout seul : prévient quand ce qui est affiché ne suit plus (serveur muet ou hors ligne). */
export const Stale = ({ query }: { query: { isError: boolean; fetchStatus: string; data?: unknown } }) =>
  query.data !== undefined && (query.isError || query.fetchStatus === 'paused')
    ? <p className="door-alert" role="alert">{tr('La liste n’est plus à jour : le serveur ne répond pas.')}</p>
    : null;
/** Chargement impossible : le message, et de quoi recommencer. */
export const LoadError = ({ error, retry }: { error: Error; retry: () => unknown }) => <Empty>{error.message}<Button onClick={() => void retry()}>{tr('Réessayer')}</Button></Empty>;
export const fmtDate = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' }) : '');
export const fmtSize = (n: number) => (n < 1024 ? tr('{n} o', { n }) : n < 1048576 ? tr('{n} Ko', { n: Math.round(n / 1024) }) : tr('{n} Mo', { n: (n / 1048576).toFixed(1) }));
/** Recherche sans accents ni majuscules, dans n'importe lequel des textes. */
const plain = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
export const matches = (query: string, ...texts: string[]) => texts.some((t) => plain(t).includes(plain(query.trim())));
export const moveItem = <T,>(list: T[], from: number, by: number): T[] => {
  const to = from + by;
  if (to < 0 || to >= list.length) return list;
  const out = [...list];
  out.splice(to, 0, ...out.splice(from, 1));
  return out;
};
export const download = (url: string) => {
  const a = document.createElement('a');
  a.href = url;
  a.download = '';
  a.click();
};
