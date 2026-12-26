import { Field } from '../ui';

const toHex = (v: string) => (/^#[0-9a-f]{6}$/i.test(v) ? v : /^#[0-9a-f]{3}$/i.test(v) ? '#' + [...v.slice(1)].map((c) => c + c).join('') : '#888888');
const THEME = [['var(--primary)', 'Principale'], ['var(--accent)', 'Accent'], ['var(--surface)', 'Surface'], ['var(--bg)', 'Fond'], ['var(--text)', 'Texte'], ['var(--muted)', 'Texte secondaire'], ['var(--on-primary)', 'Texte sur principale'], ['var(--border)', 'Bordures']];

/** Couleur libre ou couleur du thème; une couleur du thème suit les changements de thème. */
export function ColorInput({ label, value, onChange, theme = true }: { label: string; value: string; onChange: (v: string) => void; theme?: boolean }) {
  return (
    <Field label={label}>
      {(id) => (
        <div className="row">
          <input type="color" aria-label={`${label} : palette`} value={toHex(value)} onChange={(e) => onChange(e.target.value)} />
          <input id={id} value={value} placeholder={theme ? 'Par défaut' : ''} list={theme ? `${id}-c` : undefined} onChange={(e) => onChange(e.target.value)} />
          {theme && <datalist id={`${id}-c`}>{THEME.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</datalist>}
        </div>
      )}
    </Field>
  );
}
